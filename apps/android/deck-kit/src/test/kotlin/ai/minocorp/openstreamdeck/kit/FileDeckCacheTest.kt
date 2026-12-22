package ai.minocorp.openstreamdeck.kit

import deck.v1.Button
import deck.v1.GridSize
import deck.v1.Page
import deck.v1.Profile
import deck.v1.ShowProfile
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import okio.ByteString.Companion.toByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

@OptIn(ExperimentalCoroutinesApi::class)
class FileDeckCacheTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    private fun sampleSnapshot(title: String = "Launch"): ShowProfile = ShowProfile(
        profile = Profile(
            id = "p_main",
            name = "Main",
            pages = listOf(Page(buttons = listOf(Button(id = "b1", title = title, image_id = "i1", slot = 0)))),
        ),
        images = mapOf("i1" to byteArrayOf(1, 2, 3, 4).toByteString()),
        grid = GridSize(columns = 5, rows = 3),
    )

    @Test
    fun roundTripsOverwritesAndDeletesSnapshots() = runTest(UnconfinedTestDispatcher()) {
        val cache = FileDeckCache(tempFolder.newFolder("snapshots"), UnconfinedTestDispatcher())
        val id = "0123456789abcdef0123456789abcdef"

        assertNull(cache.load(id))

        val first = sampleSnapshot("First")
        cache.save(first, id)
        assertEquals(first, cache.load(id))

        val second = sampleSnapshot("Second")
        cache.save(second, id)
        assertEquals(second, cache.load(id))

        cache.remove(id)
        assertNull(cache.load(id))
    }

    @Test
    fun retainDeletesStaleEntriesAndRejectsInvalidIds() = runTest(UnconfinedTestDispatcher()) {
        val dir = tempFolder.newFolder("snapshots")
        val cache = FileDeckCache(dir, UnconfinedTestDispatcher())
        val keepId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        val dropId = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

        cache.save(sampleSnapshot("Keep"), keepId)
        cache.save(sampleSnapshot("Drop"), dropId)
        cache.save(sampleSnapshot("Bad"), "../escape")

        cache.retain(setOf(keepId))

        assertEquals("Keep", cache.load(keepId)?.profile?.pages?.first()?.buttons?.first()?.title)
        assertNull(cache.load(dropId))
        assertNull(cache.load("../escape"))
    }
}
