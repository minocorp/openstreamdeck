package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.Computer
import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.kit.HostResolver
import ai.minocorp.openstreamdeck.kit.PairingLink
import ai.minocorp.openstreamdeck.ui.ComputerStatus
import deck.v1.Welcome
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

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

data class AppUiState(
    val loaded: Boolean = false,
    val computers: List<Computer> = emptyList(),
    val currentId: String? = null,
    val pairingLink: PairingLink? = null,
    val didPair: Boolean = false,
    val overlay: AppOverlay = AppOverlay.None,
    val keepAwake: Boolean = true,
    val lastGrid: DeckSession.Grid = DeckSession.Grid.Standard,
) {
    val current: Computer?
        get() = computers.firstOrNull { it.id == currentId }
}

@OptIn(ExperimentalCoroutinesApi::class)
class AppModel(
    private val store: AppStore,
    private val deviceNameProvider: DeviceNameProvider,
    private val hostResolver: HostResolver,
    private val scope: CoroutineScope,
    private val sessionFactory: (
        computer: Computer,
        credential: DeckSession.Credential,
        deviceName: String,
        onWelcome: (Welcome) -> Unit,
    ) -> DeckSession = { computer, credential, deviceName, onWelcome ->
        DeckSession(
            computer = computer,
            credential = credential,
            deviceName = deviceName,
            scope = scope,
            hostResolver = hostResolver,
            onWelcome = onWelcome,
        )
    },
) {
    private val _uiState = MutableStateFlow(AppUiState())
    val uiState: StateFlow<AppUiState> = _uiState.asStateFlow()

    private val _session = MutableStateFlow<DeckSession?>(null)
    val session: StateFlow<DeckSession?> = _session.asStateFlow()

    val sessionSnapshot: StateFlow<DeckSession.Snapshot?> = _session
        .flatMapLatest { it?.snapshot ?: flowOf(null) }
        .stateIn(scope, SharingStarted.Eagerly, null)

    private var isActive: Boolean = false
    private var dismissAfterPairJob: Job? = null
    private var pendingDeepLink: PairingLink? = null

    init {
        scope.launch {
            val persisted = store.loadState()
            store.removeTokensExcept(persisted.computers.map { it.id }.toSet())
            _uiState.update {
                it.copy(
                    loaded = true,
                    computers = persisted.computers,
                    currentId = persisted.currentId,
                    keepAwake = persisted.keepAwake,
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
        replaceSession(
            sessionFactory(
                computer,
                DeckSession.Credential.PairingCode(link.code),
                deviceNameProvider.deviceName(),
            ) { welcome -> welcomed(computer, welcome) }
        )
    }

    fun cancelPairing() {
        dismissAfterPairJob?.cancel()
        val hadLink = _uiState.value.pairingLink != null
        _uiState.update { it.copy(didPair = false, pairingLink = null) }
        if (hadLink) {
            connect()
        }
    }

    fun select(id: String) {
        val state = _uiState.value
        if (id == state.currentId || state.computers.none { it.id == id }) return
        _uiState.update { it.copy(currentId = id) }
        persistCurrentState()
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
            store.removeToken(id)
            saveStateSnapshot()
        }
        if (wasCurrent) {
            connect()
        }
    }

    fun setKeepAwake(keepAwake: Boolean) {
        if (_uiState.value.keepAwake == keepAwake) return
        _uiState.update { it.copy(keepAwake = keepAwake) }
        persistCurrentState()
    }

    fun rememberGrid(grid: DeckSession.Grid) {
        if (_uiState.value.lastGrid == grid) return
        _uiState.update { it.copy(lastGrid = grid) }
        persistCurrentState()
    }

    fun statusOf(computer: Computer, snapshot: DeckSession.Snapshot?): ComputerStatus {
        val state = _uiState.value
        if (computer.id != state.currentId || state.pairingLink != null || snapshot == null) {
            return ComputerStatus.NotConnected
        }
        return when (snapshot.state) {
            DeckSession.State.Connected -> ComputerStatus.Connected
            DeckSession.State.Connecting, DeckSession.State.Reconnecting -> ComputerStatus.Connecting
            is DeckSession.State.Failed -> ComputerStatus.NotConnected
        }
    }

    private fun connect() {
        val computer = _uiState.value.current
        if (computer == null) {
            replaceSession(null)
            return
        }
        scope.launch {
            val token = store.tokenFor(computer.id).orEmpty()
            // Bail if user already switched computers or started pairing while reading token.
            if (_uiState.value.currentId != computer.id || _uiState.value.pairingLink != null) return@launch
            replaceSession(
                sessionFactory(
                    computer,
                    DeckSession.Credential.Token(token),
                    deviceNameProvider.deviceName(),
                ) { welcome -> welcomed(computer, welcome) }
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

    private fun welcomed(original: Computer, welcome: Welcome) {
        val updatedComputer = original.copy(name = welcome.desktop_name)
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

        scope.launch {
            if (welcome.issued_token.isNotEmpty()) {
                store.setToken(updatedComputer.id, welcome.issued_token)
            }
            saveStateSnapshot()
        }

        if (wasPairing) {
            dismissAfterPairJob?.cancel()
            dismissAfterPairJob = scope.launch {
                delay(800)
                if (_uiState.value.didPair) {
                    _uiState.update { it.copy(overlay = AppOverlay.None, didPair = false) }
                }
            }
        }
    }

    private fun persistCurrentState() {
        scope.launch { saveStateSnapshot() }
    }

    private suspend fun saveStateSnapshot() {
        val s = _uiState.value
        store.saveState(
            PersistedAppState(
                computers = s.computers,
                currentId = s.currentId,
                keepAwake = s.keepAwake,
                lastGrid = s.lastGrid,
            )
        )
    }
}
