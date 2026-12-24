import XCTest

@MainActor
final class DeckFlowTests: XCTestCase {
    private var editor: Editor!

    override func setUp() async throws {
        continueAfterFailure = false
        editor = try XCTUnwrap(Editor.fromEnvironment, "Set TEST_RUNNER_OPENSTREAMDECK_EDITOR to the editor URL of a running desktop")
        try? FileManager.default.removeItem(atPath: Editor.release)
        addTeardownBlock { _ = FileManager.default.createFile(atPath: Editor.release, contents: nil) }
        try await editor.load(title: "Quick", defaultProfile: "p_main")
    }

    func testPairPressNavigateFollowEditsAndRevoke() async throws {
        let app = try await pairedApp()

        let quick = app.buttons["Quick"]
        XCTAssertTrue(quick.waitForExistence(timeout: 15))
        XCTAssertTrue(app.navigationBars["Add Computer"].waitForNonExistence(timeout: 5))
        try expect(quick, "isEnabled == true")

        app.buttons["Fail"].tap()
        try expect(app.buttons["Fail"], "value == 'Failed, broken'")

        app.buttons["Slow"].tap()
        try expect(app.buttons["Slow"], "value == 'Running'")
        XCTAssertTrue(FileManager.default.createFile(atPath: Editor.release, contents: nil))
        try expect(app.buttons["Slow"], "value == 'Done'")

        app.buttons["Tools"].tap()
        XCTAssertTrue(app.buttons["Inner"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Quick"].exists)
        app.buttons["Back"].tap()
        XCTAssertTrue(quick.waitForExistence(timeout: 5))

        try await editor.load(title: "Renamed", defaultProfile: "p_main")
        XCTAssertTrue(app.buttons["Renamed"].waitForExistence(timeout: 5))

        try await editor.load(title: "Renamed", defaultProfile: "p_other")
        XCTAssertTrue(app.buttons["Lonely"].waitForExistence(timeout: 5))

        try await editor.revokeNewestDevice()
        XCTAssertTrue(app.staticTexts["Not Paired"].waitForExistence(timeout: 10))
        app.buttons["Pair Again"].tap()
        XCTAssertTrue(app.navigationBars["Add Computer"].waitForExistence(timeout: 5))
        app.buttons["Cancel"].tap()

        app.buttons["Menu"].tap()
        app.buttons["Settings"].tap()
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", try await editor.desktopName())).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.tap()
        app.buttons["Remove This Computer"].tap()
        app.buttons["Remove"].tap()
        app.buttons["Done"].tap()
        XCTAssertTrue(app.staticTexts["No Computers"].waitForExistence(timeout: 5))
    }

    func testOnlyTheCurrentPageTakesTouches() async throws {
        try await editor.load(profiles: """
        [{"id": "p_main", "name": "Main", "pages": [
          {"buttons": [{"id": "b_edge", "slot": 9, "title": "Edge", "action": {"type": "shell", "command": "echo leaked >&2; exit 1"}}]},
          {"buttons": [{"id": "b_second", "slot": 0, "title": "Second", "action": {"type": "shell", "command": "true"}}]}
        ]}]
        """)
        let app = try await pairedApp()
        let edge = app.buttons["Edge"]
        XCTAssertTrue(edge.waitForExistence(timeout: 15))
        XCTAssertTrue(app.navigationBars["Add Computer"].waitForNonExistence(timeout: 5))
        try expect(edge, "isEnabled == true")
        let row = edge.frame.midY

        app.swipeLeft()
        XCTAssertTrue(app.buttons["Second"].waitForExistence(timeout: 5))
        try expect(app.buttons["Second"], "isHittable == true")

        // In the margin left of the grid, where the previous page's last column lies.
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 8, dy: row)).tap()
        XCTAssertFalse(app.staticTexts["Edge · leaked"].waitForExistence(timeout: 3), "A key of another page was pressed")
    }

    func testTheMenuButtonLeavesEveryKeyFree() async throws {
        try await editor.load(grid: (8, 4), profiles: """
        [{"id": "p_main", "name": "Main", "pages": [{"buttons": [
          {"id": "b_icon", "slot": 1, "title": "", "icon": {"type": "builtin", "name": "rocket"}, "action": {"type": "shell", "command": "true"}},
          {"id": "b_last", "slot": 31, "title": "Last", "action": {"type": "shell", "command": "true"}}
        ]}]}]
        """)
        let app = try await pairedApp()
        let last = app.buttons["Last"]
        XCTAssertTrue(last.waitForExistence(timeout: 15))
        XCTAssertTrue(app.navigationBars["Add Computer"].waitForNonExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Menu"].frame.intersects(last.frame))
        XCTAssertTrue(app.buttons["Button, row 1, column 2"].exists)
    }

    private func pairedApp() async throws -> XCUIApplication {
        let app = XCUIApplication()
        // Forget what an earlier test paired with, so that only the computer paired here shows keys.
        app.launchArguments = ["-computers", ""]
        app.launch()
        app.open(try await editor.pairingURL())
        return app
    }

    /// Looks without pausing: `XCTNSPredicateExpectation` looks once a second and can miss a status that passes.
    private func expect(_ element: XCUIElement, _ predicate: String) throws {
        let expected = NSPredicate(format: predicate)
        let deadline = Date(timeIntervalSinceNow: 10)
        while !expected.evaluate(with: element) {
            _ = try XCTUnwrap(Date() < deadline ? true : nil, "Never \(predicate): \(element)")
        }
    }
}

struct Editor {
    let base: URL
    let key: String

    /// The "Slow" key runs until this file exists. The simulator shares the desktop's file system.
    static let release = NSTemporaryDirectory() + "openstreamdeck-release"

    static var fromEnvironment: Editor? {
        guard let value = ProcessInfo.processInfo.environment["OPENSTREAMDECK_EDITOR"],
              let components = URLComponents(string: value),
              let key = components.fragment?.split(separator: "&").first(where: { $0.hasPrefix("key=") })?.dropFirst(4),
              let scheme = components.scheme, let host = components.host, let port = components.port,
              let base = URL(string: "\(scheme)://\(host):\(port)")
        else { return nil }
        return Editor(base: base, key: String(key))
    }

    func desktopName() async throws -> String {
        struct State: Decodable { let desktop_name: String }
        return try JSONDecoder().decode(State.self, from: try await request("GET", "api/state")).desktop_name
    }

    func load(title: String, defaultProfile: String) async throws {
        try await load(defaultProfile: defaultProfile, profiles: """
        [
          {"id": "p_main", "name": "Main", "pages": [{"buttons": [
            {"id": "b_quick", "slot": 0, "title": "\(title)", "icon": {"type": "builtin", "name": "rocket"}, "action": {"type": "shell", "command": "true"}},
            {"id": "b_slow", "slot": 1, "title": "Slow", "background_color": "#1E6EF4", "action": {"type": "shell", "command": "while [ ! -e '\(Self.release)' ]; do sleep 0.1; done"}},
            {"id": "b_fail", "slot": 2, "title": "Fail", "background_color": "#E9152D", "action": {"type": "shell", "command": "echo broken >&2; exit 3"}},
            {"id": "b_tools", "slot": 3, "title": "Tools", "icon": {"type": "builtin", "name": "wrench"}, "folder": {"pages": [{"buttons": [
              {"id": "b_inner", "slot": 1, "title": "Inner", "action": {"type": "shell", "command": "true"}}
            ]}]}}
          ]}]},
          {"id": "p_other", "name": "Other", "pages": [{"buttons": [
            {"id": "b_lonely", "slot": 0, "title": "Lonely", "action": {"type": "shell", "command": "true"}}
          ]}]}
        ]
        """)
    }

    func load(grid: (columns: Int, rows: Int) = (5, 3), defaultProfile: String = "p_main", profiles: String) async throws {
        struct State: Decodable {
            struct Config: Decodable { let port: Int? }
            let config: Config
            let revision: Int
        }
        let state = try JSONDecoder().decode(State.self, from: try await request("GET", "api/state"))
        let port = state.config.port.map { "\"port\": \($0)," } ?? ""
        let config = """
        {"version": 1, \(port) "grid": {"columns": \(grid.columns), "rows": \(grid.rows)}, "default_profile_id": "\(defaultProfile)", "profiles": \(profiles)}
        """
        _ = try await request("PUT", "api/config", body: Data(config.utf8), headers: ["if-match": "\"\(state.revision)\""])
    }

    func pairingURL() async throws -> URL {
        struct Pairing: Decodable { let url: URL }
        let url = try JSONDecoder().decode(Pairing.self, from: try await request("POST", "api/pairing")).url
        var components = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false))
        components.queryItems = components.queryItems?.map { $0.name == "host" ? URLQueryItem(name: "host", value: "127.0.0.1") : $0 }
        return try XCTUnwrap(components.url)
    }

    func revokeNewestDevice() async throws {
        struct Device: Decodable { let id: String; let paired_at: Double }
        let devices = try JSONDecoder().decode([Device].self, from: try await request("GET", "api/devices"))
        let newest = try XCTUnwrap(devices.max { $0.paired_at < $1.paired_at })
        _ = try await request("DELETE", "api/devices/\(newest.id)")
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
        XCTAssertTrue((200..<300).contains(status), "\(method) \(path) answered \(status): \(String(decoding: data, as: UTF8.self))")
        return data
    }
}
