import Foundation
import Testing
@testable import DeckKit

struct ComputerTests {
    private let id = "4a890905b2da19458038b4ad0b134fac"
    private let fingerprint = Data(repeating: 0xAB, count: 32)

    @Test func displayNameFallsBackToIDWhenBlank() {
        let blank = Computer(id: id, name: "   ", hosts: ["192.168.0.10"], port: 33250, fingerprint: fingerprint)
        #expect(blank.displayName == id)

        let named = Computer(id: id, name: " Studio Mac ", hosts: ["192.168.0.10"], port: 33250, fingerprint: fingerprint)
        #expect(named.displayName == "Studio Mac")
    }

    @Test func deduplicatesAndFormatsIPv6URLs() {
        let computer = Computer(
            id: id,
            name: "Mac",
            hosts: ["192.168.0.10", "192.168.0.10", "fd7a:115c:a1e0::1", "[::1]", " "],
            port: 33250,
            fingerprint: fingerprint
        )
        #expect(computer.addresses == ["\(id).local", "192.168.0.10", "fd7a:115c:a1e0::1", "[::1]"])
        #expect(computer.urls.map(\.absoluteString) == [
            "wss://\(id).local:33250/",
            "wss://192.168.0.10:33250/",
            "wss://[fd7a:115c:a1e0::1]:33250/",
            "wss://[::1]:33250/",
        ])
    }
}
