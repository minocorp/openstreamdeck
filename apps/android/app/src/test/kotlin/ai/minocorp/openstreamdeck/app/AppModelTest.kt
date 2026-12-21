package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.Computer
import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.kit.HostResolver
import ai.minocorp.openstreamdeck.kit.PairingLink
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AppModelTest {

    private class FakeAppStore(
        var state: PersistedAppState = PersistedAppState(),
        val tokens: MutableMap<String, String> = mutableMapOf(),
    ) : AppStore {
        override suspend fun loadState(): PersistedAppState = state
        override suspend fun saveState(state: PersistedAppState) {
            this.state = state
        }

        override suspend fun tokenFor(desktopId: String): String? = tokens[desktopId]
        override suspend fun setToken(desktopId: String, token: String) {
            tokens[desktopId] = token
        }

        override suspend fun removeToken(desktopId: String) {
            tokens.remove(desktopId)
        }

        override suspend fun removeTokensExcept(desktopIds: Set<String>) {
            tokens.keys.retainAll(desktopIds)
        }
    }

    private fun TestScope.createModel(store: FakeAppStore): AppModel = AppModel(
        store = store,
        deviceNameProvider = DeviceNameProvider { "Test Phone" },
        hostResolver = HostResolver.None,
        scope = backgroundScope,
    )

    @Test
    fun loadsStateCleansOrphanTokensAndPersistsSettings() = runTest(UnconfinedTestDispatcher()) {
        val computer = Computer(
            id = "4a890905b2da19458038b4ad0b134fac",
            name = "Studio Mac",
            hosts = listOf("192.168.1.10"),
            port = 33250,
            fingerprint = ByteArray(32) { 1 },
        )
        val store = FakeAppStore(
            state = PersistedAppState(computers = listOf(computer), currentId = computer.id),
            tokens = mutableMapOf(computer.id to "valid_tok", "orphan_id" to "stale_tok"),
        )

        val model = createModel(store)

        assertTrue(model.uiState.value.loaded)
        assertEquals(listOf(computer), model.uiState.value.computers)
        assertEquals(mapOf(computer.id to "valid_tok"), store.tokens)

        model.setKeepAwake(false)
        model.rememberGrid(DeckSession.Grid(6, 4))

        assertFalse(store.state.keepAwake)
        assertEquals(DeckSession.Grid(6, 4), store.state.lastGrid)
    }

    @Test
    fun forgetRemovesComputerTokenAndUpdatesCurrent() = runTest(UnconfinedTestDispatcher()) {
        val first = Computer("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "Mac 1", listOf("10.0.0.1"), 1234, ByteArray(32))
        val second = Computer("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "Mac 2", listOf("10.0.0.2"), 1234, ByteArray(32))
        val store = FakeAppStore(
            state = PersistedAppState(computers = listOf(first, second), currentId = first.id),
            tokens = mutableMapOf(first.id to "t1", second.id to "t2"),
        )

        val model = createModel(store)

        model.forget(first.id)

        assertEquals(listOf(second), model.uiState.value.computers)
        assertEquals(second.id, model.uiState.value.currentId)
        assertNull(store.tokens[first.id])
        assertEquals("t2", store.tokens[second.id])
    }

    @Test
    fun deepLinkOpensAddComputerOverlayAndStartsPairing() = runTest(UnconfinedTestDispatcher()) {
        val store = FakeAppStore()
        val model = createModel(store)

        val id = "4a890905b2da19458038b4ad0b134fac"
        val fp = "528616d4c08ae8594fa85e875f2f9580bd028257030faec9df917a84b8df3d8d"
        val code = "ea832aad40dc11c54cd1a24003fd8632"
        val url = "openstreamdeck://pair?id=$id&host=127.0.0.1&port=9&fp=$fp&code=$code"

        model.openDeepLink(url)
        assertEquals(AppOverlay.AddComputer, model.uiState.value.overlay)
        assertEquals(PairingLink.parse(url), model.uiState.value.pairingLink)

        model.closeOverlay()
        assertEquals(AppOverlay.None, model.uiState.value.overlay)
        assertNull(model.uiState.value.pairingLink)
    }
}
