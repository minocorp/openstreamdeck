import Foundation
import Testing
@testable import DeckKit

@MainActor
@Suite(.serialized, .enabled(if: Editor.fromEnvironment != nil, "Set OPENSTREAMDECK_EDITOR to the URL of a running desktop's editor"))
struct LiveDesktopTests {
    @Test func pairsPressesFollowsEditsAndHonorsRevocation() async throws {
        let editor = try #require(Editor.fromEnvironment)
        try await editor.load(fixture: "Quick")
        let link = try #require(PairingLink(try await editor.pairingURL()))
        let session = DeckSession(computer: .loopback(link), credential: .pairingCode(link.code), deviceName: "DeckKitTests")
        session.start()
        defer { session.stop() }

        try await eventually { session.state == .connected && session.profile != nil }
        let buttons = try #require(session.levels.first?.pages.first?.buttons)
        #expect(buttons.map(\.title) == ["Quick", "Slow", "Fail", "Tools"])
        #expect(session.grid == .standard)
        #expect(session.images[buttons[0].imageID] != nil)
        #expect(buttons[2].backgroundColor == 0xE9152D)

        session.press("b_fail")
        try await eventually { session.statuses["b_fail"] == .failed(.reported("broken")) }

        session.press("b_slow")
        try await eventually { session.statuses["b_slow"] == .running }
        try await eventually { session.statuses["b_slow"] == .succeeded }

        session.press("b_quick")
        try await Task.sleep(for: .milliseconds(500))
        #expect(session.statuses["b_quick"] == nil)

        session.openFolder("b_tools")
        #expect(session.levels.map(\.id) == ["p_main", "b_tools"])
        try await editor.load(fixture: "Renamed")
        try await eventually { session.profile?.pages.first?.buttons.first?.title == "Renamed" }
        #expect(session.folderPath == ["b_tools"])
        session.closeFolder()
        #expect(session.levels.count == 1)

        try await editor.revoke(deviceNamed: "DeckKitTests")
        try await eventually { session.state == .failed(.tokenInvalid) }
    }

    @Test func refusesAUsedCode() async throws {
        let editor = try #require(Editor.fromEnvironment)
        let link = try #require(PairingLink(try await editor.pairingURL()))
        let first = DeckSession(computer: .loopback(link), credential: .pairingCode(link.code), deviceName: "DeckKitTests")
        first.start()
        defer { first.stop() }
        try await eventually { first.state == .connected }

        let second = DeckSession(computer: .loopback(link), credential: .pairingCode(link.code), deviceName: "DeckKitTests")
        second.start()
        defer { second.stop() }
        try await eventually { second.state == .failed(.pairingCodeInvalid) }
        try await editor.revoke(deviceNamed: "DeckKitTests")
    }

    @Test func reportsAnUnreachableComputer() async throws {
        let link = try #require(PairingLink(URL(string: "openstreamdeck://pair?id=00000000000000000000000000000000&host=127.0.0.1&port=9&fp=\(String(repeating: "0", count: 64))&code=\(String(repeating: "0", count: 32))")!))
        let session = DeckSession(computer: .loopback(link), credential: .pairingCode(link.code), deviceName: "DeckKitTests")
        session.start()
        defer { session.stop() }
        try await eventually(.seconds(8)) { session.state == .failed(.unreachable) }
    }

    private func eventually(_ timeout: Duration = .seconds(10), _ condition: () -> Bool) async throws {
        let deadline = ContinuousClock.now + timeout
        while !condition() {
            try #require(ContinuousClock.now < deadline, "Timed out")
            try await Task.sleep(for: .milliseconds(20))
        }
    }
}

extension Computer {
    static func loopback(_ link: PairingLink) -> Computer {
        Computer(id: link.desktopID, name: "", hosts: ["127.0.0.1"], port: link.port, fingerprint: link.fingerprint)
    }
}

struct Editor: Sendable {
    let base: URL
    let key: String

    static var fromEnvironment: Editor? {
        guard let value = ProcessInfo.processInfo.environment["OPENSTREAMDECK_EDITOR"],
              let components = URLComponents(string: value),
              let key = components.fragment?.split(separator: "&").first(where: { $0.hasPrefix("key=") })?.dropFirst(4),
              let scheme = components.scheme, let host = components.host, let port = components.port,
              let base = URL(string: "\(scheme)://\(host):\(port)")
        else { return nil }
        return Editor(base: base, key: String(key))
    }

    func load(fixture title: String) async throws {
        struct State: Decodable {
            struct Config: Decodable { let port: Int? }
            let config: Config
            let revision: Int
        }
        let state = try JSONDecoder().decode(State.self, from: try await request("GET", "api/state"))
        let port = state.config.port.map { "\"port\": \($0)," } ?? ""
        let config = """
        {"version": 1, \(port) "default_profile_id": "p_main", "profiles": [{"id": "p_main", "name": "Main", "pages": [{"buttons": [
          {"id": "b_quick", "slot": 0, "title": "\(title)", "icon": {"type": "builtin", "name": "rocket"}, "action": {"type": "shell", "command": "true"}},
          {"id": "b_slow", "slot": 1, "title": "Slow", "background_color": "#1E6EF4", "action": {"type": "shell", "command": "sleep 1"}},
          {"id": "b_fail", "slot": 2, "title": "Fail", "background_color": "#E9152D", "action": {"type": "shell", "command": "echo broken >&2; exit 3"}},
          {"id": "b_tools", "slot": 3, "title": "Tools", "icon": {"type": "builtin", "name": "wrench"}, "folder": {"pages": [{"buttons": [
            {"id": "b_inner", "slot": 1, "title": "Inner", "action": {"type": "shell", "command": "true"}}
          ]}]}}
        ]}]}]}
        """
        _ = try await request("PUT", "api/config", body: Data(config.utf8), headers: ["if-match": "\"\(state.revision)\""])
    }

    func pairingURL() async throws -> URL {
        struct Pairing: Decodable { let url: URL }
        return try JSONDecoder().decode(Pairing.self, from: try await request("POST", "api/pairing")).url
    }

    func revoke(deviceNamed name: String) async throws {
        struct Device: Decodable { let id: String; let name: String }
        let devices = try JSONDecoder().decode([Device].self, from: try await request("GET", "api/devices"))
        for device in devices where device.name == name {
            _ = try await request("DELETE", "api/devices/\(device.id)")
        }
    }

    private func request(_ method: String, _ path: String, body: Data? = nil, headers: [String: String] = [:]) async throws -> Data {
        var request = URLRequest(url: base.appending(path: path))
        request.httpMethod = method
        request.setValue(key, forHTTPHeaderField: "x-editor-key")
        for (field, value) in headers { request.setValue(value, forHTTPHeaderField: field) }
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "content-type")
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        try #require((200..<300).contains(status), "\(method) \(path) answered \(status): \(String(decoding: data, as: UTF8.self))")
        return data
    }
}
