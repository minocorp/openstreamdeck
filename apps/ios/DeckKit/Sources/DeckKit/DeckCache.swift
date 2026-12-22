import Foundation
import SwiftProtobuf

public struct DeckCache: Sendable {
    public static let shared = DeckCache(directory: defaultDirectory)

    private let directory: URL

    public init(directory: URL) {
        self.directory = directory
    }

    public func load(for computerID: String) -> DeckShowProfile? {
        guard let url = fileURL(for: computerID),
              let data = try? Data(contentsOf: url)
        else { return nil }
        return try? DeckShowProfile(serializedBytes: data)
    }

    public func save(_ snapshot: DeckShowProfile, for computerID: String) {
        guard let url = fileURL(for: computerID),
              let data = try? snapshot.serializedData()
        else { return }
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try? data.write(to: url, options: .atomic)
    }

    public func remove(for computerID: String) {
        guard let url = fileURL(for: computerID) else { return }
        try? FileManager.default.removeItem(at: url)
    }

    public func retain(only ids: Set<String>) {
        guard let contents = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) else { return }
        let allowed = Set(ids.map { "\($0).bin" })
        for file in contents where !allowed.contains(file.lastPathComponent) {
            try? FileManager.default.removeItem(at: file)
        }
    }

    private func fileURL(for computerID: String) -> URL? {
        let sanitized = computerID.lowercased()
        guard !sanitized.isEmpty, sanitized.allSatisfy(\.isHexDigit) else { return nil }
        return directory.appending(path: "\(sanitized).bin", directoryHint: .notDirectory)
    }

    private static var defaultDirectory: URL {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        return caches.appending(path: "DeckSnapshots", directoryHint: .isDirectory)
    }
}
