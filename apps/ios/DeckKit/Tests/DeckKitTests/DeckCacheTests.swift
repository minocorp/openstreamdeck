import Foundation
import Testing
@testable import DeckKit

struct DeckCacheTests {
    private func temporaryCache() -> (DeckCache, URL) {
        let dir = FileManager.default.temporaryDirectory.appending(path: "DeckCacheTests-\(UUID().uuidString)", directoryHint: .isDirectory)
        return (DeckCache(directory: dir), dir)
    }

    @Test func savesLoadsRetainsAndRemovesSnapshots() throws {
        let (cache, dir) = temporaryCache()
        defer { try? FileManager.default.removeItem(at: dir) }

        let idA = "4a890905b2da19458038b4ad0b134fac"
        let idB = "ea832aad40dc11c54cd1a24003fd8632"

        var snapshot = DeckShowProfile()
        snapshot.profile.id = "p_main"
        snapshot.profile.name = "Main"
        snapshot.grid.columns = 6
        snapshot.grid.rows = 4
        snapshot.images["img1"] = Data([1, 2, 3])

        cache.save(snapshot, for: idA)
        cache.save(snapshot, for: idB)

        let loaded = try #require(cache.load(for: idA))
        #expect(loaded.profile.id == "p_main")
        #expect(loaded.grid.columns == 6)
        #expect(loaded.images["img1"] == Data([1, 2, 3]))

        cache.retain(only: [idA])
        #expect(cache.load(for: idA) != nil)
        #expect(cache.load(for: idB) == nil)

        cache.remove(for: idA)
        #expect(cache.load(for: idA) == nil)
    }

    @Test func rejectsNonHexComputerIDs() {
        let (cache, dir) = temporaryCache()
        defer { try? FileManager.default.removeItem(at: dir) }

        var snapshot = DeckShowProfile()
        snapshot.profile.id = "p"
        cache.save(snapshot, for: "../escape")
        #expect(cache.load(for: "../escape") == nil)
    }
}
