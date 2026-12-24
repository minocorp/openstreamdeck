package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.Computer
import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.kit.DeckSnapshotStore
import ai.minocorp.openstreamdeck.kit.HostResolver
import ai.minocorp.openstreamdeck.kit.PairingLink
import ai.minocorp.openstreamdeck.ui.ComputerStatus
import deck.v1.Button
import deck.v1.Page
import deck.v1.Profile
import deck.v1.ShowProfile
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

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

    private class FakeSnapshotStore(
        val entries: MutableMap<String, ShowProfile> = mutableMapOf(),
    ) : DeckSnapshotStore {
        override suspend fun load(computerId: String): ShowProfile? = entries[computerId]
        override suspend fun save(snapshot: ShowProfile, computerId: String) {
            entries[computerId] = snapshot
        }

        override suspend fun remove(computerId: String) {
            entries.remove(computerId)
        }

        override suspend fun retain(only: Set<String>) {
            entries.keys.retainAll(only)
        }
    }

    private fun TestScope.createModel(
        store: AppStore,
        snapshotStore: FakeSnapshotStore = FakeSnapshotStore(),
        onSessionCreated: ((deviceName: String, initialSnapshot: ShowProfile?) -> Unit)? = null,
        isLocalNetworkAllowed: () -> Boolean = { true },
    ): AppModel {
        val dispatcher = UnconfinedTestDispatcher(testScheduler)
        return AppModel(
            store = store,
            deviceNameProvider = DeviceNameProvider { "Pixel 9" },
            hostResolver = HostResolver.None,
            scope = backgroundScope,
            snapshotStore = snapshotStore,
            imageDecoder = ImageDecoder.None,
            decodeDispatcher = dispatcher,
            isLocalNetworkAllowed = isLocalNetworkAllowed,
            sessionFactory = { computer, credential, deviceName, initialSnapshot, onWelcome ->
                onSessionCreated?.invoke(deviceName, initialSnapshot)
                DeckSession(
                    computer = computer,
                    credential = credential,
                    deviceName = deviceName,
                    scope = backgroundScope,
                    hostResolver = HostResolver.None,
                    snapshotStore = snapshotStore,
                    initialSnapshot = initialSnapshot,
                    onWelcome = onWelcome,
                )
            },
        )
    }

    @Test
    fun loadsStateCleansOrphanTokensAndSnapshotsAndPersistsSettings() = runTest(UnconfinedTestDispatcher()) {
        val computer = Computer(
            id = "4a890905b2da19458038b4ad0b134fac",
            name = "Studio PC",
            hosts = listOf("192.168.1.10"),
            port = 33250,
            fingerprint = ByteArray(32) { 1 },
        )
        val cached = ShowProfile(
            profile = Profile(
                id = "p_main",
                name = "Main",
                pages = listOf(Page(buttons = listOf(Button(id = "b1", title = "Go", slot = 0)))),
            )
        )
        val store = FakeAppStore(
            state = PersistedAppState(computers = listOf(computer), currentId = computer.id),
            tokens = mutableMapOf(computer.id to "valid_tok", "orphan_id" to "stale_tok"),
        )
        val snapshots = FakeSnapshotStore(
            entries = mutableMapOf(computer.id to cached, "orphan_id" to cached),
        )

        val model = createModel(store, snapshots)

        assertTrue(model.uiState.value.loaded)
        assertEquals(listOf(computer), model.uiState.value.computers)
        assertEquals(mapOf(computer.id to "valid_tok"), store.tokens)
        assertEquals(setOf(computer.id), snapshots.entries.keys)
        assertEquals("Pixel 9", model.uiState.value.effectiveDeviceName)

        model.setKeepAwake(false)
        model.setHapticsEnabled(false)
        model.rememberGrid(DeckSession.Grid(6, 4))

        assertFalse(store.state.keepAwake)
        assertFalse(store.state.hapticsEnabled)
        assertEquals(DeckSession.Grid(6, 4), store.state.lastGrid)
    }

    @Test
    fun updatingDeviceNamePersistsAndReconnectsWithNewName() = runTest(UnconfinedTestDispatcher()) {
        val computer = Computer(
            id = "4a890905b2da19458038b4ad0b134fac",
            name = "Studio PC",
            hosts = listOf("192.168.1.10"),
            port = 33250,
            fingerprint = ByteArray(32) { 1 },
        )
        val store = FakeAppStore(
            state = PersistedAppState(computers = listOf(computer), currentId = computer.id),
            tokens = mutableMapOf(computer.id to "tok"),
        )
        val createdNames = mutableListOf<String>()
        val model = createModel(store, onSessionCreated = { name, _ -> createdNames += name })

        model.updateDeviceName("  Desk Phone  ")

        assertEquals("Desk Phone", model.uiState.value.customDeviceName)
        assertEquals("Desk Phone", model.uiState.value.effectiveDeviceName)
        assertEquals("Desk Phone", store.state.customDeviceName)
        assertEquals(listOf("Desk Phone"), createdNames)

        // Clearing custom name falls back to system default device name.
        model.updateDeviceName("   ")
        assertEquals("", model.uiState.value.customDeviceName)
        assertEquals("Pixel 9", model.uiState.value.effectiveDeviceName)
        assertEquals(listOf("Desk Phone", "Pixel 9"), createdNames)
    }

    @Test
    fun forgetRemovesComputerTokenSnapshotAndUpdatesCurrent() = runTest(UnconfinedTestDispatcher()) {
        val first = Computer("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "PC 1", listOf("10.0.0.1"), 1234, ByteArray(32))
        val second = Computer("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "PC 2", listOf("10.0.0.2"), 1234, ByteArray(32))
        val sample = ShowProfile(profile = Profile(id = "p1", name = "Main"))
        val store = FakeAppStore(
            state = PersistedAppState(computers = listOf(first, second), currentId = first.id),
            tokens = mutableMapOf(first.id to "t1", second.id to "t2"),
        )
        val snapshots = FakeSnapshotStore(
            entries = mutableMapOf(first.id to sample, second.id to sample),
        )

        val model = createModel(store, snapshots)

        model.forget(first.id)

        assertEquals(listOf(second), model.uiState.value.computers)
        assertEquals(second.id, model.uiState.value.currentId)
        assertNull(store.tokens[first.id])
        assertEquals("t2", store.tokens[second.id])
        assertNull(snapshots.entries[first.id])
        assertEquals(sample, snapshots.entries[second.id])
    }

    @Test
    fun offlineStatusMapsToNotConnected() = runTest(UnconfinedTestDispatcher()) {
        val computer = Computer("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "PC 1", listOf("10.0.0.1"), 1234, ByteArray(32))
        val store = FakeAppStore(state = PersistedAppState(computers = listOf(computer), currentId = computer.id))
        val model = createModel(store)

        assertEquals(
            ComputerStatus.NotConnected,
            model.statusOf(computer, DeckSession.Snapshot(state = DeckSession.State.Offline)),
        )
        assertEquals(
            ComputerStatus.Connected,
            model.statusOf(computer, DeckSession.Snapshot(state = DeckSession.State.Connected)),
        )
        assertEquals(
            ComputerStatus.Connecting,
            model.statusOf(computer, DeckSession.Snapshot(state = DeckSession.State.Reconnecting)),
        )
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
        // The screen is still fading out, and must not bring the camera and its prompt back.
        assertFalse(model.uiState.value.isScanning)
    }

    @Test
    fun staysOffTheLocalNetworkUntilAllowed() = runTest(UnconfinedTestDispatcher()) {
        val computer = Computer("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "PC 1", listOf("10.0.0.1"), 1234, ByteArray(32))
        val store = FakeAppStore(
            state = PersistedAppState(computers = listOf(computer), currentId = computer.id),
            tokens = mutableMapOf(computer.id to "tok"),
        )
        var allowed = false
        var sessions = 0
        val model = createModel(store, onSessionCreated = { _, _ -> sessions += 1 }, isLocalNetworkAllowed = { allowed })

        model.setActive(true)
        model.openDeepLink(
            "openstreamdeck://pair?id=${"4".repeat(32)}&host=10.0.0.2&port=9&fp=${"5".repeat(64)}&code=${"6".repeat(32)}",
        )
        assertEquals(0, sessions)
        assertFalse(model.uiState.value.localNetworkAllowed)
        assertEquals(AppOverlay.AddComputer, model.uiState.value.overlay)

        allowed = true
        model.refreshLocalNetwork()
        assertEquals(1, sessions)
        assertTrue(model.uiState.value.localNetworkAllowed)
    }

    @Test
    fun waitsForTheTokenRatherThanConnectingWithoutIt() = runTest(UnconfinedTestDispatcher()) {
        val computer = Computer("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "PC 1", listOf("10.0.0.1"), 1234, ByteArray(32))
        var failures = 2
        val store = object : AppStore by FakeAppStore(
            state = PersistedAppState(computers = listOf(computer), currentId = computer.id),
        ) {
            override suspend fun tokenFor(desktopId: String): String {
                if (failures-- > 0) throw IOException("The token key is unavailable")
                return "tok"
            }
        }
        var sessions = 0
        val model = createModel(store, onSessionCreated = { _, _ -> sessions += 1 })

        model.setActive(true)
        assertEquals(0, sessions)
        advanceTimeBy(2_000)
        assertEquals(1, sessions)
    }
}
