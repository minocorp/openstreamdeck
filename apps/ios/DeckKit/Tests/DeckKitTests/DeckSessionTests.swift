import CoreGraphics
import Foundation
import ImageIO
import Synchronization
import Testing
@testable import DeckKit

@MainActor
struct DeckSessionTests {
    private let computer = Computer(
        id: "4a890905b2da19458038b4ad0b134fac",
        name: "Studio Mac",
        hosts: ["127.0.0.1"],
        port: 33250,
        fingerprint: Data(repeating: 1, count: 32)
    )

    private var fastTimings: DeckSession.Timings {
        DeckSession.Timings(
            slowPress: .milliseconds(200),
            welcomeTimeout: .seconds(2),
            keepAliveInterval: .seconds(30),
            keepAliveTimeout: .seconds(2),
            succeededDisplay: .milliseconds(150),
            failedDisplay: .milliseconds(200),
            announcementDisplay: .milliseconds(150)
        )
    }

    @Test func handlesPressStatusesFolderNavigationAndProfilePruning() async throws {
        let transport = MockTransport()
        transport.enqueue(.with {
            $0.welcome = .with {
                $0.desktopName = "Studio Mac"
            }
        })
        transport.enqueue(.with {
            $0.showProfile = sampleShowProfile(profileID: "p_main", profileName: "Main", includeFolder: true, imageKey: "img1")
        })

        let session = DeckSession(
            computer: computer,
            credential: .token("tok"),
            deviceName: "iPhone",
            cache: nil,
            timings: fastTimings,
            connectTransport: { _, _ in transport }
        )
        session.start()
        defer { session.stop() }

        try await eventually { session.state == .connected && session.profile?.id == "p_main" }
        #expect(session.images["img1"] != nil)

        session.press("b_fast")
        try await eventually { transport.presses.count == 1 }
        let fastID = transport.presses[0].pressID
        transport.enqueue(.with {
            $0.pressResult = .with {
                $0.pressID = fastID
                $0.ok = true
            }
        })
        try await Task.sleep(for: .milliseconds(250))
        #expect(session.statuses["b_fast"] == nil)

        session.press("b_slow")
        try await eventually { session.statuses["b_slow"] == .running }
        let slowID = transport.presses[1].pressID
        transport.enqueue(.with {
            $0.pressResult = .with {
                $0.pressID = slowID
                $0.ok = true
            }
        })
        try await eventually { session.statuses["b_slow"] == .succeeded }
        try await eventually { session.statuses["b_slow"] == nil }

        session.press("b_fail")
        try await eventually { transport.presses.count == 3 }
        let failID = transport.presses[2].pressID
        transport.enqueue(.with {
            $0.pressResult = .with {
                $0.pressID = failID
                $0.ok = false
                $0.errorMessage = "boom"
            }
        })
        try await eventually { session.statuses["b_fail"] == .failed("boom") }
        #expect(session.failureNotice?.message == "boom")
        try await eventually { session.statuses["b_fail"] == nil && session.failureNotice == nil }

        session.openFolder("b_folder")
        #expect(session.levels.map(\.id) == ["p_main", "b_folder"])

        transport.enqueue(.with {
            $0.showProfile = sampleShowProfile(profileID: "p_main", profileName: "Main", includeFolder: false, imageKey: nil)
        })
        try await eventually { session.folderPath.isEmpty }
        #expect(session.images["img1"] != nil)

        transport.enqueue(.with {
            $0.showProfile = sampleShowProfile(profileID: "p_other", profileName: "Xcode", includeFolder: false, imageKey: nil)
        })
        try await eventually { session.announcedProfile == "Xcode" }
        try await eventually { session.announcedProfile == nil }
    }

    @Test func hydratesFromCacheAndPreservesImagesUntilFirstReconnectProfile() async throws {
        let dir = FileManager.default.temporaryDirectory.appending(path: "DeckSessionTests-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: dir) }
        let cache = DeckCache(directory: dir)
        cache.save(sampleShowProfile(profileID: "p_cached", profileName: "Cached", includeFolder: false, imageKey: "old_img"), for: computer.id)

        let transport = MockTransport()
        transport.enqueue(.with { $0.welcome = .with { $0.desktopName = "Studio Mac" } })

        let session = DeckSession(
            computer: computer,
            credential: .token("tok"),
            deviceName: "iPhone",
            cache: cache,
            timings: fastTimings,
            connectTransport: { _, _ in transport }
        )

        #expect(session.profile?.id == "p_cached")
        #expect(session.images["old_img"] != nil)

        session.start()
        defer { session.stop() }

        try await eventually { session.state == .connected }
        #expect(session.images["old_img"] != nil)

        transport.enqueue(.with {
            $0.showProfile = sampleShowProfile(profileID: "p_live", profileName: "Live", includeFolder: false, imageKey: "new_img")
        })
        try await eventually { session.profile?.id == "p_live" }
        #expect(session.images["new_img"] != nil)
        #expect(session.images["old_img"] == nil)
    }

    @Test func clearsCacheOnTokenInvalidAndSurfacesLocalNetworkDenied() async throws {
        let dir = FileManager.default.temporaryDirectory.appending(path: "DeckSessionTests-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: dir) }
        let cache = DeckCache(directory: dir)
        cache.save(sampleShowProfile(profileID: "p_cached", profileName: "Cached", includeFolder: false, imageKey: nil), for: computer.id)

        let rejectedTransport = MockTransport()
        rejectedTransport.enqueue(.with { $0.rejected = .with { $0.reason = .tokenInvalid } })

        let revokedSession = DeckSession(
            computer: computer,
            credential: .token("bad"),
            deviceName: "iPhone",
            cache: cache,
            timings: fastTimings,
            connectTransport: { _, _ in rejectedTransport }
        )
        revokedSession.start()
        defer { revokedSession.stop() }
        try await eventually { revokedSession.state == .failed(.tokenInvalid) }
        #expect(cache.load(for: computer.id) == nil)

        let deniedSession = DeckSession(
            computer: computer,
            credential: .pairingCode("00000000000000000000000000000000"),
            deviceName: "iPhone",
            cache: nil,
            timings: fastTimings,
            connectTransport: { _, _ in throw DeckSession.Failure.localNetworkDenied }
        )
        deniedSession.start()
        defer { deniedSession.stop() }
        try await eventually { deniedSession.state == .failed(.localNetworkDenied) }
    }

    @Test func reactsToOfflineAndReconnectsImmediatelyWhenNetworkReturns() async throws {
        let (stream, continuation) = AsyncStream.makeStream(of: NetworkAvailability.self)
        let attempts = Mutex(0)
        let transport = MockTransport()
        transport.enqueue(.with { $0.welcome = .with { $0.desktopName = "Studio Mac" } })

        let session = DeckSession(
            computer: computer,
            credential: .token("tok"),
            deviceName: "iPhone",
            cache: nil,
            timings: fastTimings,
            networkUpdates: { stream },
            connectTransport: { _, _ in
                let count = attempts.withLock { value -> Int in
                    value += 1
                    return value
                }
                if count == 1 { throw ConnectionError.unreachable }
                return transport
            }
        )
        session.start()
        defer {
            session.stop()
            continuation.finish()
        }

        try await eventually { attempts.withLock { $0 } == 1 }
        continuation.yield(.unsatisfied)
        try await eventually { session.state == .offline }

        continuation.yield(.satisfied(interfaceIDs: [1]))
        try await eventually { session.state == .connected }
    }

    private func sampleShowProfile(profileID: String, profileName: String, includeFolder: Bool, imageKey: String?) -> DeckShowProfile {
        var buttons: [DeckButton] = [
            .with { $0.id = "b_fast"; $0.slot = 0; $0.title = "Fast"; $0.imageID = imageKey ?? "" },
            .with { $0.id = "b_slow"; $0.slot = 1; $0.title = "Slow" },
            .with { $0.id = "b_fail"; $0.slot = 2; $0.title = "Fail" },
        ]
        if includeFolder {
            buttons.append(.with {
                $0.id = "b_folder"
                $0.slot = 3
                $0.title = "Folder"
                $0.folder = .with {
                    $0.pages = [.with {
                        $0.buttons = [.with { $0.id = "b_inner"; $0.slot = 1; $0.title = "Inner" }]
                    }]
                }
            })
        }
        return .with {
            $0.profile = .with {
                $0.id = profileID
                $0.name = profileName
                $0.pages = [.with { $0.buttons = buttons }]
            }
            $0.grid = .with { $0.columns = 5; $0.rows = 3 }
            if let imageKey {
                $0.images[imageKey] = Self.onePixelPNG
            }
        }
    }

    private static let onePixelPNG: Data = {
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let context = CGContext(data: nil, width: 2, height: 2, bitsPerComponent: 8, bytesPerRow: 8, space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        context.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
        context.fill(CGRect(x: 0, y: 0, width: 2, height: 2))
        let image = context.makeImage()!
        let data = NSMutableData()
        let destination = CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil)!
        CGImageDestinationAddImage(destination, image, nil)
        CGImageDestinationFinalize(destination)
        return data as Data
    }()

    private func eventually(_ timeout: Duration = .seconds(3), _ condition: () -> Bool) async throws {
        let deadline = ContinuousClock.now + timeout
        while !condition() {
            try #require(ContinuousClock.now < deadline)
            try await Task.sleep(for: .milliseconds(10))
        }
    }
}

private final class MockTransport: DeckTransport, Sendable {
    private struct Storage {
        var sent: [DeckPhoneMessage] = []
        var incoming: [DeckDesktopMessage] = []
        var waiter: CheckedContinuation<DeckDesktopMessage, any Error>?
        var closed = false
    }

    private let storage = Mutex(Storage())

    var presses: [DeckPress] {
        storage.withLock { state in
            state.sent.compactMap {
                if case .press(let press)? = $0.body { press } else { nil }
            }
        }
    }

    func enqueue(_ message: DeckDesktopMessage) {
        let waiter = storage.withLock { state -> CheckedContinuation<DeckDesktopMessage, any Error>? in
            if let waiter = state.waiter {
                state.waiter = nil
                return waiter
            }
            state.incoming.append(message)
            return nil
        }
        waiter?.resume(returning: message)
    }

    func send(_ message: DeckPhoneMessage) async throws {
        let closed = storage.withLock { state -> Bool in
            guard !state.closed else { return true }
            state.sent.append(message)
            return false
        }
        if closed { throw ConnectionError.unreachable }
    }

    func receive() async throws -> DeckDesktopMessage {
        try await withCheckedThrowingContinuation { continuation in
            enum Outcome {
                case message(DeckDesktopMessage)
                case closed
                case waiting
            }
            let outcome = storage.withLock { state -> Outcome in
                if !state.incoming.isEmpty {
                    return .message(state.incoming.removeFirst())
                }
                if state.closed {
                    return .closed
                }
                state.waiter = continuation
                return .waiting
            }
            switch outcome {
            case .message(let message): continuation.resume(returning: message)
            case .closed: continuation.resume(throwing: ConnectionError.unreachable)
            case .waiting: break
            }
        }
    }

    func ping(timeout: Duration) async -> Bool {
        true
    }

    func close() {
        let waiter = storage.withLock { state -> CheckedContinuation<DeckDesktopMessage, any Error>? in
            state.closed = true
            let waiter = state.waiter
            state.waiter = nil
            return waiter
        }
        waiter?.resume(throwing: ConnectionError.unreachable)
    }
}
