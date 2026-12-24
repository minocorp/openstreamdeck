import CoreGraphics
import Foundation
import ImageIO
import Observation

@Observable @MainActor
public final class DeckSession {
    public enum Credential: Sendable {
        case token(String)
        case pairingCode(String)
    }

    public enum State: Equatable, Sendable {
        case connecting
        case connected
        case reconnecting
        case offline
        case failed(Failure)
    }

    public enum Failure: Error, Equatable, Sendable {
        case unreachable
        case incompatible
        case pairingCodeInvalid
        case tokenInvalid
        case localNetworkDenied
    }

    public enum PressStatus: Equatable, Sendable {
        case running
        case succeeded
        case failed(PressFailure)
    }

    public enum PressFailure: Equatable, Sendable {
        case reported(String?)
        /// The connection was lost before the result came, so the action may or may not have run.
        case unconfirmed
    }

    public struct FailureNotice: Equatable, Sendable {
        public let buttonID: String
        public let title: String
        public let failure: PressFailure
    }

    public struct Level: Identifiable, Sendable {
        public let id: String
        public let pages: [DeckPage]
    }

    public struct Grid: Equatable, Sendable {
        public static let standard = Grid(columns: 5, rows: 3)
        static let sides = 1...16

        public let columns: Int
        public let rows: Int

        public init(columns: Int, rows: Int) {
            self.columns = columns
            self.rows = rows
        }

        init(_ size: DeckGridSize?) {
            guard let size, Self.sides.contains(Int(size.columns)), Self.sides.contains(Int(size.rows)) else {
                self = .standard
                return
            }
            self.init(columns: Int(size.columns), rows: Int(size.rows))
        }

        public var cells: Int { columns * rows }
    }

    struct Timings: Sendable {
        var slowPress: Duration = .milliseconds(300)
        var welcomeTimeout: Duration = .seconds(10)
        var keepAliveInterval: Duration = .seconds(5)
        var keepAliveTimeout: Duration = .seconds(3)
        var outOfReachDelay: Duration = .seconds(15)
        var screenHold: Duration = .seconds(180)
        var succeededDisplay: Duration = .milliseconds(1500)
        var failedDisplay: Duration = .seconds(4)
        var announcementDisplay: Duration = .seconds(2)

        static let live = Timings()
    }

    public private(set) var computer: Computer
    public private(set) var state = State.connecting
    public private(set) var isOutOfReach = false
    /// Connected now, or lost the connection only a few minutes ago.
    public private(set) var isRecentlyConnected = false
    public private(set) var profile: DeckProfile?
    public private(set) var grid = Grid.standard
    public private(set) var images: [String: CGImage] = [:]
    public private(set) var statuses: [String: PressStatus] = [:]
    public private(set) var folderPath: [String] = []
    public private(set) var announcedProfile: String?
    public private(set) var failureNotice: FailureNotice?

    @ObservationIgnored private var credential: Credential
    @ObservationIgnored private let deviceName: String
    @ObservationIgnored private let onWelcome: @MainActor (Computer, DeckWelcome) -> Void
    @ObservationIgnored private let connectTransport: @Sendable (Computer, Bool) async throws -> any DeckTransport
    @ObservationIgnored private let networkUpdates: (() -> AsyncStream<NetworkAvailability>)?
    @ObservationIgnored private let cache: DeckCache?
    @ObservationIgnored private let timings: Timings

    @ObservationIgnored private var runner: Task<Void, Never>?
    @ObservationIgnored private var monitorTask: Task<Void, Never>?
    @ObservationIgnored private var sendTask: Task<Void, Never>?
    @ObservationIgnored private var sendContinuation: AsyncStream<DeckPhoneMessage>.Continuation?
    @ObservationIgnored private var backoffWakeup: CheckedContinuation<Void, Never>?
    @ObservationIgnored private var connection: (any DeckTransport)?
    @ObservationIgnored private var probe: AsyncStream<Void>.Continuation?
    @ObservationIgnored private var outOfReachTask: Task<Void, Never>?
    @ObservationIgnored private var screenHoldTask: Task<Void, Never>?
    @ObservationIgnored private var nextPressID: UInt32 = 0
    @ObservationIgnored private var pending: [UInt32: (buttonID: String, start: ContinuousClock.Instant)] = [:]
    @ObservationIgnored private var latest: [String: UInt32] = [:]
    @ObservationIgnored private var timers: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var announcement: Task<Void, Never>?
    @ObservationIgnored private var failureNoticeTask: Task<Void, Never>?
    @ObservationIgnored private var rawImages: [String: Data] = [:]
    @ObservationIgnored private var isNetworkAvailable = true

    public convenience init(
        computer: Computer,
        credential: Credential,
        deviceName: String,
        cache: DeckCache? = .shared,
        onWelcome: @escaping @MainActor (Computer, DeckWelcome) -> Void = { _, _ in }
    ) {
        self.init(
            computer: computer,
            credential: credential,
            deviceName: deviceName,
            cache: cache,
            timings: .live,
            networkUpdates: { NetworkMonitor.updates() },
            connectTransport: { try await DeckConnection.open($0, isPairing: $1) },
            onWelcome: onWelcome
        )
    }

    init(
        computer: Computer,
        credential: Credential,
        deviceName: String,
        cache: DeckCache?,
        timings: Timings = .live,
        networkUpdates: (() -> AsyncStream<NetworkAvailability>)? = nil,
        connectTransport: @escaping @Sendable (Computer, Bool) async throws -> any DeckTransport,
        onWelcome: @escaping @MainActor (Computer, DeckWelcome) -> Void = { _, _ in }
    ) {
        self.computer = computer
        self.credential = credential
        self.deviceName = deviceName
        self.cache = cache
        self.timings = timings
        self.networkUpdates = networkUpdates
        self.connectTransport = connectTransport
        self.onWelcome = onWelcome
        if case .token = credential, let cached = cache?.load(for: computer.id) {
            hydrate(from: cached)
        }
    }

    public var levels: [Level] {
        guard let profile else { return [] }
        var levels = [Level(id: profile.id, pages: profile.pages)]
        for id in folderPath {
            guard let folder = levels.last?.pages.lazy.flatMap(\.buttons).first(where: { $0.id == id && $0.hasFolder }) else { break }
            levels.append(Level(id: folder.id, pages: folder.folder.pages))
        }
        return levels
    }

    public func start() {
        guard runner == nil else { return }
        state = isNetworkAvailable ? .connecting : .offline
        startNetworkMonitor()
        startOutOfReachCountdown()
        runner = Task { await run() }
    }

    public func stop() {
        runner?.cancel()
        runner = nil
        monitorTask?.cancel()
        monitorTask = nil
        wakeBackoff()
        tearDownConnection()
        announcement?.cancel()
        announcement = nil
        announcedProfile = nil
        failureNoticeTask?.cancel()
        failureNoticeTask = nil
        failureNotice = nil
        clearPresses()
        resetReach()
    }

    public func retry() {
        if case .failed = state {
            stop()
            start()
        } else if runner == nil {
            start()
        } else {
            wakeBackoff()
        }
    }

    public func openFolder(_ buttonID: String) {
        guard levels.last?.pages.contains(where: { $0.buttons.contains { $0.id == buttonID && $0.hasFolder } }) == true else { return }
        folderPath.append(buttonID)
    }

    public func closeFolder() {
        _ = folderPath.popLast()
    }

    public func press(_ buttonID: String) {
        guard state == .connected, let sendContinuation else { return }
        nextPressID &+= 1
        let pressID = nextPressID
        pending[pressID] = (buttonID, .now)
        latest[buttonID] = pressID
        statuses[buttonID] = nil
        if failureNotice?.buttonID == buttonID {
            clearFailureNotice()
        }
        timers[buttonID]?.cancel()
        let slowDelay = timings.slowPress
        timers[buttonID] = Task { [weak self] in
            try? await Task.sleep(for: slowDelay)
            guard !Task.isCancelled, let self, self.latest[buttonID] == pressID else { return }
            self.statuses[buttonID] = .running
            self.probe?.yield()
        }
        var press = DeckPress()
        press.pressID = pressID
        press.buttonID = buttonID
        sendContinuation.yield(.with { $0.press = press })
    }

    private func hydrate(from snapshot: DeckShowProfile) {
        guard snapshot.hasProfile else { return }
        grid = Grid(snapshot.hasGrid ? snapshot.grid : nil)
        profile = snapshot.profile
        images = Self.decodeSync(snapshot.images)
        rawImages = snapshot.images.filter { images[$0.key] != nil }
    }

    private func startNetworkMonitor() {
        guard monitorTask == nil, let networkUpdates else { return }
        monitorTask = Task { [weak self] in
            var previous: NetworkAvailability?
            for await availability in networkUpdates() {
                guard !Task.isCancelled, let self else { return }
                let changed = previous != availability
                previous = availability
                self.handleNetworkChange(availability, changed: changed)
            }
        }
    }

    private func handleNetworkChange(_ availability: NetworkAvailability, changed: Bool) {
        isNetworkAvailable = availability.isSatisfied
        guard changed else { return }
        probe?.yield()
        if !availability.isSatisfied {
            if state == .connecting || state == .reconnecting {
                state = .offline
            }
            return
        }
        if state == .offline {
            state = profile == nil ? .connecting : .reconnecting
            resetReach()
            startOutOfReachCountdown()
        }
        wakeBackoff()
    }

    private func run() async {
        var attempt = 0
        while !Task.isCancelled {
            if !isNetworkAvailable {
                state = .offline
                await sleepBackoff(.seconds(5))
                continue
            }
            do {
                try await serve { attempt = 0 }
            } catch let failure as Failure {
                if !Task.isCancelled { end(failure) }
                return
            } catch {
                if case .pairingCode = credential, !Task.isCancelled {
                    end(.unreachable)
                    return
                }
            }
            guard !Task.isCancelled else { return }
            tearDownConnection()
            if state == .connected {
                failPendingPresses()
                startOutOfReachCountdown()
                startScreenRelease()
            }
            if !isNetworkAvailable {
                state = .offline
            } else if state == .connected || profile != nil {
                state = .reconnecting
            }
            attempt += 1
            let delay = Duration.seconds(min(1 << min(attempt - 1, 3), 5))
            await sleepBackoff(delay)
        }
    }

    private func sleepBackoff(_ duration: Duration) async {
        guard !Task.isCancelled else { return }
        let sleepTask = Task { [weak self] in
            try? await Task.sleep(for: duration)
            self?.wakeBackoff()
        }
        await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                if Task.isCancelled {
                    continuation.resume()
                    return
                }
                backoffWakeup?.resume()
                backoffWakeup = continuation
            }
        } onCancel: {
            Task { @MainActor [weak self] in
                self?.wakeBackoff()
            }
        }
        sleepTask.cancel()
    }

    private func wakeBackoff() {
        let waiting = backoffWakeup
        backoffWakeup = nil
        waiting?.resume()
    }

    private func serve(onWelcome reset: () -> Void) async throws {
        let isPairing: Bool = if case .pairingCode = credential { true } else { false }
        let connection = try await connectTransport(computer, isPairing)
        defer {
            connection.close()
            if self.connection === connection {
                tearDownConnection()
            }
        }
        try Task.checkCancellation()
        self.connection = connection
        dropUnusedImages()
        try await connection.send(.with { $0.hello = hello })
        let welcome = try await welcome(from: connection)
        try Task.checkCancellation()
        if !welcome.issuedToken.isEmpty { credential = .token(welcome.issuedToken) }
        adopt(welcome)
        state = .connected
        resetReach()
        isRecentlyConnected = true
        startSendLoop(for: connection)
        reset()
        onWelcome(computer, welcome)
        let (probes, probe) = AsyncStream.makeStream(of: Void.self, bufferingPolicy: .bufferingNewest(1))
        self.probe = probe
        let keepAliveInterval = timings.keepAliveInterval
        let keepAliveTimeout = timings.keepAliveTimeout
        try await withThrowingTaskGroup(of: Void.self) { group in
            group.addTask {
                while true {
                    try await Task.sleep(for: keepAliveInterval)
                    probe.yield()
                }
            }
            group.addTask {
                for await _ in probes {
                    guard await connection.ping(timeout: keepAliveTimeout) else {
                        connection.close()
                        return
                    }
                }
            }
            while true {
                await handle(try await connection.receive())
            }
        }
    }

    private func startSendLoop(for connection: any DeckTransport) {
        sendContinuation?.finish()
        sendTask?.cancel()
        let (stream, continuation) = AsyncStream.makeStream(of: DeckPhoneMessage.self)
        sendContinuation = continuation
        sendTask = Task {
            for await message in stream {
                guard !Task.isCancelled else { return }
                do {
                    try await connection.send(message)
                } catch {
                    connection.close()
                    return
                }
            }
        }
    }

    private func tearDownConnection() {
        probe?.finish()
        probe = nil
        sendContinuation?.finish()
        sendContinuation = nil
        sendTask?.cancel()
        sendTask = nil
        connection?.close()
        connection = nil
    }

    private var hello: DeckHello {
        var hello = DeckHello()
        hello.deviceName = deviceName
        switch credential {
        case .token(let token): hello.token = token
        case .pairingCode(let code): hello.pairingCode = code
        }
        hello.imageIds = images.keys.sorted()
        return hello
    }

    private func adopt(_ welcome: DeckWelcome) {
        computer.name = welcome.desktopName
        if !welcome.hosts.isEmpty, let port = UInt16(exactly: welcome.port), port > 0 {
            computer.hosts = welcome.hosts
            computer.port = port
        }
    }

    /// Only between connections: the desktop counts on the phone keeping every image it sent or was told about.
    private func dropUnusedImages() {
        let used = profile.map { Self.imageIDs(in: $0.pages) } ?? []
        rawImages = rawImages.filter { used.contains($0.key) }
        images = images.filter { used.contains($0.key) }
    }

    private func welcome(from connection: any DeckTransport) async throws -> DeckWelcome {
        let timeout = timings.welcomeTimeout
        let timer = Task {
            try await Task.sleep(for: timeout)
            connection.close()
        }
        defer { timer.cancel() }
        switch try await connection.receive().body {
        case .welcome(let welcome)?:
            return welcome
        case .rejected?:
            if case .pairingCode = credential { throw Failure.pairingCodeInvalid }
            throw Failure.tokenInvalid
        default:
            throw ConnectionError.unexpectedMessage
        }
    }

    private func handle(_ message: DeckDesktopMessage) async {
        switch message.body {
        case .showProfile(let shown)?:
            await show(shown)
        case .pressResult(let result)?:
            complete(result)
        default:
            break
        }
    }

    private func show(_ message: DeckShowProfile) async {
        let decoded = await Self.decode(message.images)
        guard !Task.isCancelled else { return }
        rawImages.merge(message.images.filter { decoded[$0.key] != nil }) { _, new in new }
        images.merge(decoded) { _, new in new }
        let previous = profile?.id
        grid = Grid(message.hasGrid ? message.grid : nil)
        profile = message.profile
        if previous == message.profile.id {
            folderPath = Array(folderPath.prefix(max(0, levels.count - 1)))
        } else {
            folderPath = []
            if previous != nil { announce(message.profile.name) }
        }
        persistSnapshot(profile: message.profile, grid: message.hasGrid ? message.grid : nil)
    }

    private func persistSnapshot(profile: DeckProfile, grid: DeckGridSize?) {
        guard let cache else { return }
        let referenced = Self.imageIDs(in: profile.pages)
        let keptImages = rawImages.filter { referenced.contains($0.key) }
        var snapshot = DeckShowProfile()
        snapshot.profile = profile
        snapshot.images = keptImages
        if let grid {
            snapshot.grid = grid
        }
        let id = computer.id
        Task.detached(priority: .utility) {
            cache.save(snapshot, for: id)
        }
    }

    private static func imageIDs(in pages: [DeckPage]) -> Set<String> {
        var ids = Set<String>()
        func walk(_ pages: [DeckPage]) {
            for button in pages.lazy.flatMap(\.buttons) {
                if !button.imageID.isEmpty { ids.insert(button.imageID) }
                if button.hasFolder { walk(button.folder.pages) }
            }
        }
        walk(pages)
        return ids
    }

    @concurrent private nonisolated static func decode(_ images: [String: Data]) async -> [String: CGImage] {
        decodeSync(images)
    }

    private nonisolated static func decodeSync(_ images: [String: Data]) -> [String: CGImage] {
        images.compactMapValues { data in
            guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
            return CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
        }
    }

    private func complete(_ result: DeckPressResult) {
        guard let press = pending.removeValue(forKey: result.pressID), latest[press.buttonID] == result.pressID else { return }
        if !result.ok {
            settle(press.buttonID, as: .failed(.reported(result.errorMessage.isEmpty ? nil : result.errorMessage)))
        } else if press.start.duration(to: .now) > timings.slowPress {
            settle(press.buttonID, as: .succeeded)
        } else {
            settle(press.buttonID, as: nil)
        }
    }

    private func failPendingPresses() {
        for (pressID, press) in pending.sorted(by: { $0.key < $1.key }) where latest[press.buttonID] == pressID {
            settle(press.buttonID, as: .failed(.unconfirmed))
        }
        pending = [:]
    }

    private func settle(_ buttonID: String, as status: PressStatus?) {
        latest[buttonID] = nil
        timers[buttonID]?.cancel()
        statuses[buttonID] = status
        guard let status else { return }
        var displayDuration = timings.succeededDisplay
        if case .failed(let failure) = status {
            showFailureNotice(buttonID: buttonID, failure: failure)
            displayDuration = timings.failedDisplay
        }
        timers[buttonID] = Task { [weak self] in
            try? await Task.sleep(for: displayDuration)
            guard !Task.isCancelled else { return }
            self?.statuses[buttonID] = nil
        }
    }

    private func showFailureNotice(buttonID: String, failure: PressFailure) {
        let title = buttonTitle(for: buttonID) ?? ""
        failureNotice = FailureNotice(buttonID: buttonID, title: title, failure: failure)
        failureNoticeTask?.cancel()
        let displayDuration = timings.failedDisplay
        failureNoticeTask = Task { [weak self] in
            try? await Task.sleep(for: displayDuration)
            guard !Task.isCancelled else { return }
            self?.failureNotice = nil
        }
    }

    private func clearFailureNotice() {
        failureNoticeTask?.cancel()
        failureNoticeTask = nil
        failureNotice = nil
    }

    private func buttonTitle(for id: String) -> String? {
        func search(_ pages: [DeckPage]) -> String? {
            for button in pages.lazy.flatMap(\.buttons) {
                if button.id == id { return button.title }
                if button.hasFolder, let found = search(button.folder.pages) { return found }
            }
            return nil
        }
        guard let profile else { return nil }
        return search(profile.pages)
    }

    private func announce(_ name: String) {
        announcedProfile = name
        announcement?.cancel()
        let displayDuration = timings.announcementDisplay
        announcement = Task { [weak self] in
            try? await Task.sleep(for: displayDuration)
            guard !Task.isCancelled else { return }
            self?.announcedProfile = nil
        }
    }

    private func end(_ failure: Failure) {
        state = .failed(failure)
        if failure == .tokenInvalid {
            cache?.remove(for: computer.id)
        }
        tearDownConnection()
        resetReach()
    }

    private func startOutOfReachCountdown() {
        guard outOfReachTask == nil else { return }
        let delay = timings.outOfReachDelay
        outOfReachTask = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            self?.isOutOfReach = true
        }
    }

    private func startScreenRelease() {
        let hold = timings.screenHold
        screenHoldTask = Task { [weak self] in
            try? await Task.sleep(for: hold)
            guard !Task.isCancelled else { return }
            self?.isRecentlyConnected = false
        }
    }

    private func resetReach() {
        outOfReachTask?.cancel()
        outOfReachTask = nil
        isOutOfReach = false
        screenHoldTask?.cancel()
        screenHoldTask = nil
        isRecentlyConnected = false
    }

    private func clearPresses() {
        timers.values.forEach { $0.cancel() }
        timers = [:]
        pending = [:]
        latest = [:]
        statuses = [:]
    }
}
