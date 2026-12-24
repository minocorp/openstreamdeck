package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.Computer
import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.kit.DeckSnapshotStore
import ai.minocorp.openstreamdeck.kit.HostResolver
import ai.minocorp.openstreamdeck.kit.NetworkMonitor
import ai.minocorp.openstreamdeck.kit.PairingLink
import ai.minocorp.openstreamdeck.ui.ComputerStatus
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.ImageBitmap
import deck.v1.ShowProfile
import deck.v1.Welcome
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

sealed interface AppOverlay {
    data object None : AppOverlay
    data object AddComputer : AppOverlay
    data class Settings(val route: SettingsRoute = SettingsRoute.Root) : AppOverlay
}

sealed interface SettingsRoute {
    data object Root : SettingsRoute
    data class ComputerDetail(val id: String) : SettingsRoute
    data object Licenses : SettingsRoute
}

@Immutable
data class DeckRenderState(
    val snapshot: DeckSession.Snapshot,
    val images: Map<String, ImageBitmap>,
)

data class AppUiState(
    val loaded: Boolean = false,
    val computers: List<Computer> = emptyList(),
    val currentId: String? = null,
    val pairingLink: PairingLink? = null,
    val didPair: Boolean = false,
    val overlay: AppOverlay = AppOverlay.None,
    val keepAwake: Boolean = true,
    val hapticsEnabled: Boolean = true,
    /** Android 17 and later keep apps off the local network until the user allows it. */
    val localNetworkAllowed: Boolean = true,
    val customDeviceName: String = "",
    val defaultDeviceName: String = "",
    val lastGrid: DeckSession.Grid = DeckSession.Grid.Standard,
) {
    val current: Computer?
        get() = computers.firstOrNull { it.id == currentId }

    val effectiveDeviceName: String
        get() = customDeviceName.trim().ifEmpty { defaultDeviceName }

    /** The camera looks for a code only while its screen is the one being shown, not while it leaves. */
    val isScanning: Boolean
        get() = overlay == AppOverlay.AddComputer && pairingLink == null && !didPair
}

@OptIn(ExperimentalCoroutinesApi::class)
class AppModel(
    private val store: AppStore,
    private val deviceNameProvider: DeviceNameProvider,
    private val hostResolver: HostResolver,
    private val scope: CoroutineScope,
    private val snapshotStore: DeckSnapshotStore = DeckSnapshotStore.None,
    private val networkMonitor: NetworkMonitor = NetworkMonitor.AlwaysOnline,
    private val imageDecoder: ImageDecoder = ImageDecoder.Android,
    private val decodeDispatcher: CoroutineDispatcher = Dispatchers.Default,
    private val isLocalNetworkAllowed: () -> Boolean = { true },
    private val sessionFactory: (
        computer: Computer,
        credential: DeckSession.Credential,
        deviceName: String,
        initialSnapshot: ShowProfile?,
        onWelcome: (Computer, Welcome) -> Unit,
    ) -> DeckSession = { computer, credential, deviceName, initialSnapshot, onWelcome ->
        DeckSession(
            computer = computer,
            credential = credential,
            deviceName = deviceName,
            scope = scope,
            hostResolver = hostResolver,
            snapshotStore = snapshotStore,
            networkMonitor = networkMonitor,
            initialSnapshot = initialSnapshot,
            onWelcome = onWelcome,
        )
    },
) {
    private val defaultName: String = deviceNameProvider.deviceName()

    private val _uiState = MutableStateFlow(
        AppUiState(defaultDeviceName = defaultName, localNetworkAllowed = isLocalNetworkAllowed()),
    )
    val uiState: StateFlow<AppUiState> = _uiState.asStateFlow()

    private val _session = MutableStateFlow<DeckSession?>(null)
    val session: StateFlow<DeckSession?> = _session.asStateFlow()

    val sessionSnapshot: StateFlow<DeckSession.Snapshot?> = _session
        .flatMapLatest { it?.snapshot ?: flowOf(null) }
        .stateIn(scope, SharingStarted.Eagerly, null)

    private val imageCache = DecodedImageCache(imageDecoder)

    /**
     * Emits each [DeckSession.Snapshot] paired with its pre-decoded [ImageBitmap]s so the deck
     * renders newly received profiles and cached snapshots atomically without an icon pop-in frame.
     */
    val deckRenderState: StateFlow<DeckRenderState?> = sessionSnapshot
        .mapLatest { snapshot ->
            if (snapshot == null) {
                imageCache.sync(emptyMap())
                null
            } else {
                val decoded = imageCache.fastMatch(snapshot.images)
                    ?: withContext(decodeDispatcher) { imageCache.sync(snapshot.images) }
                DeckRenderState(snapshot = snapshot, images = decoded)
            }
        }
        .stateIn(scope, SharingStarted.Eagerly, null)

    private val persistTrigger = Channel<Unit>(Channel.CONFLATED)

    private var isActive: Boolean = false
    private var dismissAfterPairJob: Job? = null
    private var connectJob: Job? = null
    private var pendingDeepLink: PairingLink? = null

    init {
        scope.launch {
            for (signal in persistTrigger) {
                saveStateSnapshot()
            }
        }

        scope.launch {
            val persisted = store.loadState()
            val validIds = persisted.computers.map { it.id }.toSet()
            // Left for the next launch if the token key is unavailable for a moment.
            try {
                store.removeTokensExcept(validIds)
            } catch (_: IOException) {
            }
            snapshotStore.retain(validIds)
            _uiState.update {
                it.copy(
                    loaded = true,
                    computers = persisted.computers,
                    currentId = persisted.currentId,
                    keepAwake = persisted.keepAwake,
                    hapticsEnabled = persisted.hapticsEnabled,
                    customDeviceName = persisted.customDeviceName,
                    lastGrid = persisted.lastGrid,
                )
            }
            val queued = pendingDeepLink
            pendingDeepLink = null
            if (queued != null) {
                pair(queued)
            } else if (isActive && _session.value == null) {
                connect()
            }
        }
    }

    fun setActive(active: Boolean) {
        isActive = active
        if (!active) {
            _session.value?.stop()
        } else if (!_uiState.value.loaded) {
            return
        } else if (_session.value == null) {
            connect()
        } else {
            _session.value?.start()
        }
    }

    fun openDeepLink(rawUrl: String) {
        val link = PairingLink.parse(rawUrl) ?: return
        if (!_uiState.value.loaded) {
            pendingDeepLink = link
            return
        }
        pair(link)
    }

    fun openAddComputer() {
        _uiState.update { it.copy(overlay = AppOverlay.AddComputer, didPair = false) }
    }

    fun openSettings() {
        _uiState.update { it.copy(overlay = AppOverlay.Settings(SettingsRoute.Root)) }
    }

    fun navigateSettings(route: SettingsRoute) {
        _uiState.update { it.copy(overlay = AppOverlay.Settings(route)) }
    }

    fun closeOverlay() {
        val wasAdd = _uiState.value.overlay is AppOverlay.AddComputer
        _uiState.update { it.copy(overlay = AppOverlay.None) }
        if (wasAdd) cancelPairing()
    }

    fun pair(link: PairingLink) {
        dismissAfterPairJob?.cancel()
        val existingName = _uiState.value.computers.firstOrNull { it.id == link.desktopId }?.name.orEmpty()
        val computer = Computer(link = link, name = existingName)
        _uiState.update {
            it.copy(
                overlay = AppOverlay.AddComputer,
                didPair = false,
                pairingLink = link,
            )
        }
        connectJob?.cancel()
        replaceSession(
            if (_uiState.value.localNetworkAllowed) {
                sessionFactory(
                    computer,
                    DeckSession.Credential.PairingCode(link.code),
                    _uiState.value.effectiveDeviceName,
                    null,
                    ::welcomed,
                )
            } else {
                null
            },
        )
    }

    /** Call when the permission may have changed: after asking for it, and on returning from Settings. */
    fun refreshLocalNetwork() {
        val allowed = isLocalNetworkAllowed()
        if (allowed == _uiState.value.localNetworkAllowed) return
        _uiState.update { it.copy(localNetworkAllowed = allowed) }
        if (!_uiState.value.loaded) return
        val link = _uiState.value.pairingLink
        if (link != null) pair(link) else connect()
    }

    fun retryPairing() {
        val link = _uiState.value.pairingLink ?: return
        pair(link)
    }

    fun cancelPairing() {
        dismissAfterPairJob?.cancel()
        val hadLink = _uiState.value.pairingLink != null
        _uiState.update { it.copy(didPair = false, pairingLink = null) }
        if (hadLink) {
            connect()
        }
    }

    fun reconnect() {
        val activeSession = _session.value
        if (activeSession != null) {
            activeSession.retry()
        } else {
            connect()
        }
    }

    fun select(id: String) {
        val state = _uiState.value
        if (id == state.currentId || state.computers.none { it.id == id }) return
        _uiState.update { it.copy(currentId = id) }
        requestPersist()
        connect()
    }

    fun forget(id: String) {
        val state = _uiState.value
        val remaining = state.computers.filterNot { it.id == id }
        val wasCurrent = state.currentId == id
        val nextCurrentId = if (wasCurrent) remaining.firstOrNull()?.id else state.currentId

        _uiState.update { current ->
            val nextOverlay = when (val overlay = current.overlay) {
                is AppOverlay.Settings -> AppOverlay.Settings(SettingsRoute.Root)
                else -> overlay
            }
            current.copy(
                computers = remaining,
                currentId = nextCurrentId,
                overlay = nextOverlay,
            )
        }
        scope.launch {
            retryingStorage { store.removeToken(id) }
            snapshotStore.remove(id)
            requestPersist()
        }
        if (wasCurrent) {
            connect()
        }
    }

    fun setKeepAwake(keepAwake: Boolean) {
        if (_uiState.value.keepAwake == keepAwake) return
        _uiState.update { it.copy(keepAwake = keepAwake) }
        requestPersist()
    }

    fun setHapticsEnabled(enabled: Boolean) {
        if (_uiState.value.hapticsEnabled == enabled) return
        _uiState.update { it.copy(hapticsEnabled = enabled) }
        requestPersist()
    }

    fun updateDeviceName(rawName: String) {
        val trimmed = rawName.trim()
        if (trimmed == _uiState.value.customDeviceName) return
        _uiState.update { it.copy(customDeviceName = trimmed) }
        requestPersist()
        if (_uiState.value.pairingLink == null && _uiState.value.current != null) {
            connect()
        }
    }

    fun rememberGrid(grid: DeckSession.Grid) {
        if (_uiState.value.lastGrid == grid) return
        _uiState.update { it.copy(lastGrid = grid) }
        requestPersist()
    }

    fun statusOf(computer: Computer, snapshot: DeckSession.Snapshot?): ComputerStatus {
        val state = _uiState.value
        if (computer.id != state.currentId || state.pairingLink != null || snapshot == null) {
            return ComputerStatus.NotConnected
        }
        return when (snapshot.state) {
            DeckSession.State.Connected -> ComputerStatus.Connected
            DeckSession.State.Connecting, DeckSession.State.Reconnecting -> ComputerStatus.Connecting
            DeckSession.State.Offline, is DeckSession.State.Failed -> ComputerStatus.NotConnected
        }
    }

    private fun connect() {
        connectJob?.cancel()
        val computer = _uiState.value.current
        if (computer == null || !_uiState.value.localNetworkAllowed) {
            replaceSession(null)
            return
        }
        connectJob = scope.launch {
            val token = retryingStorage { store.tokenFor(computer.id) }.orEmpty()
            val cachedSnapshot = snapshotStore.load(computer.id)
            // Bail if user already switched computers or started pairing while reading storage.
            if (_uiState.value.currentId != computer.id || _uiState.value.pairingLink != null) return@launch
            replaceSession(
                sessionFactory(
                    computer,
                    DeckSession.Credential.Token(token),
                    _uiState.value.effectiveDeviceName,
                    cachedSnapshot,
                    ::welcomed,
                )
            )
        }
    }

    private fun replaceSession(next: DeckSession?) {
        _session.value?.stop()
        _session.value = next
        if (isActive || _uiState.value.pairingLink != null) {
            next?.start()
        }
    }

    private fun welcomed(updatedComputer: Computer, welcome: Welcome) {
        val wasPairing = _uiState.value.pairingLink != null

        _uiState.update { state ->
            val list = state.computers.toMutableList()
            val index = list.indexOfFirst { it.id == updatedComputer.id }
            if (index >= 0) list[index] = updatedComputer else list.add(updatedComputer)
            state.copy(
                computers = list,
                currentId = updatedComputer.id,
                pairingLink = if (wasPairing) null else state.pairingLink,
                didPair = if (wasPairing) true else state.didPair,
            )
        }

        requestPersist()
        if (welcome.issued_token.isNotEmpty()) {
            scope.launch { retryingStorage { store.setToken(updatedComputer.id, welcome.issued_token) } }
        }

        if (wasPairing) {
            dismissAfterPairJob?.cancel()
            dismissAfterPairJob = scope.launch {
                delay(800)
                if (_uiState.value.didPair) {
                    _uiState.update { it.copy(overlay = AppOverlay.None) }
                }
            }
        }
    }

    /** The tokens stay unreadable for as long as the Keystore fails, which passes. */
    private suspend fun <T> retryingStorage(block: suspend () -> T): T {
        var wait = 500.milliseconds
        while (true) {
            try {
                return block()
            } catch (_: IOException) {
                delay(wait)
                wait = (wait * 2).coerceAtMost(30.seconds)
            }
        }
    }

    private fun requestPersist() {
        persistTrigger.trySend(Unit)
    }

    private suspend fun saveStateSnapshot() {
        val s = _uiState.value
        store.saveState(
            PersistedAppState(
                computers = s.computers,
                currentId = s.currentId,
                keepAwake = s.keepAwake,
                hapticsEnabled = s.hapticsEnabled,
                customDeviceName = s.customDeviceName,
                lastGrid = s.lastGrid,
            )
        )
    }
}
