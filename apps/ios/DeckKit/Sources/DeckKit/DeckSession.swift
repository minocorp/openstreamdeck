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
        case failed(Failure)
    }

    public enum Failure: Error, Equatable, Sendable {
        case unreachable
        case incompatible
        case pairingCodeInvalid
        case tokenInvalid
    }

    public enum PressStatus: Equatable, Sendable {
        case running
        case succeeded
        case failed(String?)
    }

    public struct Level: Identifiable, Sendable {
        public let id: String
        public let pages: [DeckPage]
    }

    /// The grid every page is laid out on. A button's slot counts its cells in reading order.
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

    public static let slowPress = Duration.milliseconds(300)

    public let computer: Computer
    public private(set) var state = State.connecting
    public private(set) var profile: DeckProfile?
    public private(set) var grid = Grid.standard
    public private(set) var images: [String: CGImage] = [:]
    public private(set) var statuses: [String: PressStatus] = [:]
    public private(set) var folderPath: [String] = []
    public private(set) var announcedProfile: String?

    @ObservationIgnored private var credential: Credential
    @ObservationIgnored private let deviceName: String
    @ObservationIgnored private let onWelcome: @MainActor (DeckWelcome) -> Void
    @ObservationIgnored private var runner: Task<Void, Never>?
    @ObservationIgnored private var connection: DeckConnection?
    @ObservationIgnored private var nextPressID: UInt32 = 0
    @ObservationIgnored private var pending: [UInt32: (buttonID: String, start: ContinuousClock.Instant)] = [:]
    @ObservationIgnored private var latest: [String: UInt32] = [:]
    @ObservationIgnored private var timers: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var announcement: Task<Void, Never>?

    public init(computer: Computer, credential: Credential, deviceName: String, onWelcome: @escaping @MainActor (DeckWelcome) -> Void = { _ in }) {
        self.computer = computer
        self.credential = credential
        self.deviceName = deviceName
        self.onWelcome = onWelcome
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
        state = .connecting
        runner = Task { await run() }
    }

    public func stop() {
        runner?.cancel()
        runner = nil
        connection?.close()
        connection = nil
        clearPresses()
    }

    public func openFolder(_ buttonID: String) {
        guard levels.last?.pages.contains(where: { $0.buttons.contains { $0.id == buttonID && $0.hasFolder } }) == true else { return }
        folderPath.append(buttonID)
    }

    public func closeFolder() {
        _ = folderPath.popLast()
    }

    public func press(_ buttonID: String) {
        guard state == .connected, let connection else { return }
        nextPressID &+= 1
        let pressID = nextPressID
        pending[pressID] = (buttonID, .now)
        latest[buttonID] = pressID
        statuses[buttonID] = nil
        timers[buttonID]?.cancel()
        timers[buttonID] = Task { [weak self] in
            try? await Task.sleep(for: Self.slowPress)
            guard !Task.isCancelled, let self, self.latest[buttonID] == pressID else { return }
            self.statuses[buttonID] = .running
        }
        var press = DeckPress()
        press.pressID = pressID
        press.buttonID = buttonID
        Task { try? await connection.send(.with { $0.press = press }) }
    }

    private func run() async {
        var attempt = 0
        while !Task.isCancelled {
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
            connection = nil
            clearPresses()
            if state == .connected { state = .reconnecting }
            attempt += 1
            try? await Task.sleep(for: .seconds(min(1 << min(attempt - 1, 3), 5)))
        }
    }

    private func serve(onWelcome reset: () -> Void) async throws {
        let connection = try await DeckConnection.open(computer)
        defer { connection.close() }
        try Task.checkCancellation()
        self.connection = connection
        try await connection.send(.with { $0.hello = hello })
        let welcome = try await welcome(from: connection)
        try Task.checkCancellation()
        if !welcome.issuedToken.isEmpty { credential = .token(welcome.issuedToken) }
        images = [:]
        state = .connected
        reset()
        onWelcome(welcome)
        try await withThrowingTaskGroup(of: Void.self) { group in
            group.addTask { await Self.keepAlive(connection) }
            while true {
                await handle(try await connection.receive())
            }
        }
    }

    private var hello: DeckHello {
        var hello = DeckHello()
        hello.deviceName = deviceName
        switch credential {
        case .token(let token): hello.token = token
        case .pairingCode(let code): hello.pairingCode = code
        }
        return hello
    }

    private func welcome(from connection: DeckConnection) async throws -> DeckWelcome {
        let timer = Task {
            try await Task.sleep(for: .seconds(10))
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

    private nonisolated static func keepAlive(_ connection: DeckConnection) async {
        while true {
            do {
                try await Task.sleep(for: .seconds(5))
            } catch {
                return
            }
            guard await connection.ping(timeout: .seconds(10)) else {
                connection.close()
                return
            }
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
        images.merge(decoded) { _, new in new }
        let previous = profile?.id
        grid = Grid(message.hasGrid ? message.grid : nil)
        profile = message.profile
        if previous == message.profile.id {
            folderPath = Array(folderPath.prefix(levels.count - 1))
        } else {
            folderPath = []
            if previous != nil { announce(message.profile.name) }
        }
    }

    @concurrent private nonisolated static func decode(_ images: [String: Data]) async -> [String: CGImage] {
        images.compactMapValues { data in
            guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
            return CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
        }
    }

    private func complete(_ result: DeckPressResult) {
        guard let press = pending.removeValue(forKey: result.pressID), latest[press.buttonID] == result.pressID else { return }
        let buttonID = press.buttonID
        latest[buttonID] = nil
        timers[buttonID]?.cancel()
        let status: PressStatus? = if !result.ok {
            .failed(result.errorMessage.isEmpty ? nil : result.errorMessage)
        } else if press.start.duration(to: .now) > Self.slowPress {
            .succeeded
        } else {
            nil
        }
        statuses[buttonID] = status
        guard status != nil else { return }
        timers[buttonID] = Task { [weak self] in
            try? await Task.sleep(for: result.ok ? .seconds(1.5) : .seconds(4))
            guard !Task.isCancelled else { return }
            self?.statuses[buttonID] = nil
        }
    }

    private func announce(_ name: String) {
        announcedProfile = name
        announcement?.cancel()
        announcement = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            self?.announcedProfile = nil
        }
    }

    private func end(_ failure: Failure) {
        state = .failed(failure)
        connection = nil
        clearPresses()
    }

    private func clearPresses() {
        timers.values.forEach { $0.cancel() }
        timers = [:]
        pending = [:]
        latest = [:]
        statuses = [:]
    }
}
