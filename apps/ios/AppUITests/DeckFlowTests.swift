import XCTest

@MainActor
final class DeckFlowTests: XCTestCase {
    private var editor: Editor!

    override func setUp() async throws {
        continueAfterFailure = false
        editor = try XCTUnwrap(Editor.fromEnvironment, "Set TEST_RUNNER_OPENSTREAMDECK_EDITOR to the editor URL of a running desktop")
        try await editor.load(title: "Quick", defaultProfile: "p_main")
    }

    func testPairPressNavigateFollowEditsAndRevoke() async throws {
        let app = XCUIApplication()
        app.launch()
        app.open(try await editor.pairingURL())

        let quick = app.buttons["Quick"]
        XCTAssertTrue(quick.waitForExistence(timeout: 15))
        XCTAssertTrue(app.navigationBars["Add Computer"].waitForNonExistence(timeout: 5))
        try await expect(quick, "isEnabled == true")

        app.buttons["Fail"].tap()
        try await expect(app.buttons["Fail"], "value == 'Failed, broken'")

        app.buttons["Slow"].tap()
        try await expect(app.buttons["Slow"], "value == 'Running'")
        try await expect(app.buttons["Slow"], "value == 'Done'")

        app.buttons["Tools"].tap()
        XCTAssertTrue(app.buttons["Inner"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Quick"].exists)
        app.buttons["Back"].tap()
        XCTAssertTrue(quick.waitForExistence(timeout: 5))

        try await editor.load(title: "Renamed", defaultProfile: "p_main")
        XCTAssertTrue(app.buttons["Renamed"].waitForExistence(timeout: 5))

        try await editor.load(title: "Renamed", defaultProfile: "p_other")
        XCTAssertTrue(app.staticTexts["Other Profile"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Lonely"].exists)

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

    private func expect(_ element: XCUIElement, _ predicate: String) async throws {
        let expectation = XCTNSPredicateExpectation(predicate: NSPredicate(format: predicate), object: element)
        await fulfillment(of: [expectation], timeout: 10)
    }
}

struct Editor {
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

    func desktopName() async throws -> String {
        struct State: Decodable { let desktop_name: String }
        return try JSONDecoder().decode(State.self, from: try await request("GET", "api/state")).desktop_name
    }

    func load(title: String, defaultProfile: String) async throws {
        struct State: Decodable {
            struct Config: Decodable { let port: Int? }
            let config: Config
        }
        let state = try JSONDecoder().decode(State.self, from: try await request("GET", "api/state"))
        let port = state.config.port.map { "\"port\": \($0)," } ?? ""
        let config = """
        {"version": 1, \(port) "default_profile_id": "\(defaultProfile)", "profiles": [
          {"id": "p_main", "name": "Main", "pages": [{"buttons": [
            {"id": "b_quick", "slot": 0, "title": "\(title)", "icon": {"type": "builtin", "name": "rocket"}, "action": {"type": "shell", "command": "true"}},
            {"id": "b_slow", "slot": 1, "title": "Slow", "background_color": "#1E6EF4", "action": {"type": "shell", "command": "sleep 2"}},
            {"id": "b_fail", "slot": 2, "title": "Fail", "background_color": "#E9152D", "action": {"type": "shell", "command": "echo broken >&2; exit 3"}},
            {"id": "b_tools", "slot": 3, "title": "Tools", "icon": {"type": "builtin", "name": "wrench"}, "folder": {"pages": [{"buttons": [
              {"id": "b_inner", "slot": 1, "title": "Inner", "action": {"type": "shell", "command": "true"}}
            ]}]}}
          ]}]},
          {"id": "p_other", "name": "Other", "pages": [{"buttons": [
            {"id": "b_lonely", "slot": 0, "title": "Lonely", "action": {"type": "shell", "command": "true"}}
          ]}]}
        ]}
        """
        _ = try await request("PUT", "api/config", body: Data(config.utf8))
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

    private func request(_ method: String, _ path: String, body: Data? = nil) async throws -> Data {
        var request = URLRequest(url: base.appending(path: path))
        request.httpMethod = method
        request.setValue(key, forHTTPHeaderField: "x-editor-key")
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
