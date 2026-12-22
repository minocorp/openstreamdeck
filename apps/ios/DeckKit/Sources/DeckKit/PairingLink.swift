import Foundation

public struct PairingLink: Hashable, Sendable {
    public let desktopID: String
    public let hosts: [String]
    public let port: UInt16
    public let fingerprint: Data
    public let code: String

    public init?(_ url: URL) {
        guard url.scheme == "openstreamdeck", url.host() == "pair",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
        else { return nil }
        let query = Dictionary(items.compactMap { item in item.value.map { (item.name, $0) } }) { first, _ in first }
        guard let id = query["id"].flatMap({ Self.hex($0, bytes: 16) }),
              let hosts = query["host"]?.split(separator: ",").map({ $0.trimmingCharacters(in: .whitespacesAndNewlines) }).filter({ !$0.isEmpty }),
              !hosts.isEmpty,
              let port = query["port"].flatMap({ UInt16($0) }), port > 0,
              let fingerprint = query["fp"].flatMap({ Self.hex($0, bytes: 32) }),
              let code = query["code"].flatMap({ Self.hex($0, bytes: 16) })
        else { return nil }
        desktopID = id
        self.hosts = hosts
        self.port = port
        self.fingerprint = Data(hex: fingerprint)
        self.code = code
    }

    public init?(string: String) {
        guard let url = URL(string: string.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        self.init(url)
    }

    private static func hex(_ value: String, bytes: Int) -> String? {
        let lowered = value.lowercased()
        guard lowered.count == bytes * 2, lowered.allSatisfy(\.isHexDigit) else { return nil }
        return lowered
    }
}

extension Data {
    init(hex: String) {
        self.init(stride(from: 0, to: hex.count, by: 2).map { offset in
            let start = hex.index(hex.startIndex, offsetBy: offset)
            return UInt8(hex[start..<hex.index(start, offsetBy: 2)], radix: 16)!
        })
    }
}
