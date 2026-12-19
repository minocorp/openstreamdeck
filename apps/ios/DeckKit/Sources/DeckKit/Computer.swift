import Foundation

public struct Computer: Codable, Hashable, Identifiable, Sendable {
    public let id: String
    public var name: String
    public var hosts: [String]
    public var port: UInt16
    public var fingerprint: Data

    public init(id: String, name: String, hosts: [String], port: UInt16, fingerprint: Data) {
        self.id = id
        self.name = name
        self.hosts = hosts
        self.port = port
        self.fingerprint = fingerprint
    }

    public init(link: PairingLink, name: String = "") {
        self.init(id: link.desktopID, name: name, hosts: link.hosts, port: link.port, fingerprint: link.fingerprint)
    }

    var addresses: [String] {
        ["\(id).local"] + hosts
    }
}
