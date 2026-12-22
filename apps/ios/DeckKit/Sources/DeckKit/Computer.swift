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

    public var displayName: String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? id : trimmed
    }

    var addresses: [String] {
        var seen = Set<String>()
        return (["\(id).local"] + hosts).compactMap { raw in
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, seen.insert(trimmed).inserted else { return nil }
            return trimmed
        }
    }

    var urls: [URL] {
        addresses.compactMap { Self.websocketURL(host: $0, port: port) }
    }

    static func websocketURL(host: String, port: UInt16) -> URL? {
        let formatted = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
        return URL(string: "wss://\(formatted):\(port)/")
    }
}
