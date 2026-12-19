import Foundation
import Testing
@testable import DeckKit

struct PairingLinkTests {
    private let id = "4a890905b2da19458038b4ad0b134fac"
    private let fingerprint = "528616d4c08ae8594fa85e875f2f9580bd028257030faec9df917a84b8df3d8d"
    private let code = "ea832aad40dc11c54cd1a24003fd8632"

    private func link(_ query: String) -> PairingLink? {
        PairingLink(URL(string: "openstreamdeck://pair?\(query)")!)
    }

    @Test func readsEveryField() throws {
        let link = try #require(link("id=\(id)&host=192.168.0.10,100.64.0.2&port=33250&fp=\(fingerprint.uppercased())&code=\(code)"))
        #expect(link.desktopID == id)
        #expect(link.hosts == ["192.168.0.10", "100.64.0.2"])
        #expect(link.port == 33250)
        #expect(link.fingerprint.count == 32)
        #expect(link.fingerprint.first == 0x52)
        #expect(link.code == code)
        #expect(Computer(link: link).addresses == ["\(id).local", "192.168.0.10", "100.64.0.2"])
    }

    @Test(arguments: [
        "host=10.0.0.1&port=33250&fp=FP&code=CODE",
        "id=ID&port=33250&fp=FP&code=CODE",
        "id=ID&host=10.0.0.1&port=0&fp=FP&code=CODE",
        "id=ID&host=10.0.0.1&port=70000&fp=FP&code=CODE",
        "id=ID&host=10.0.0.1&port=33250&fp=abc&code=CODE",
        "id=ID&host=10.0.0.1&port=33250&fp=FP&code=zz832aad40dc11c54cd1a24003fd8632",
    ])
    func rejectsMissingOrMalformedFields(query: String) {
        let filled = query.replacingOccurrences(of: "ID", with: id).replacingOccurrences(of: "FP", with: fingerprint).replacingOccurrences(of: "CODE", with: code)
        #expect(link(filled) == nil)
    }

    @Test func rejectsOtherLinks() {
        #expect(PairingLink(URL(string: "https://example.com/pair?id=\(id)")!) == nil)
        #expect(PairingLink(URL(string: "openstreamdeck://open?id=\(id)")!) == nil)
    }
}
