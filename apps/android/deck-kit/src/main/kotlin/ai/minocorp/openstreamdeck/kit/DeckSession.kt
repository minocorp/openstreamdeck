package ai.minocorp.openstreamdeck.kit

import deck.v1.DesktopMessage
import deck.v1.GridSize
import deck.v1.Hello
import deck.v1.Page
import deck.v1.PhoneMessage
import deck.v1.Press
import deck.v1.PressResult
import deck.v1.Profile
import deck.v1.ShowProfile
import deck.v1.Welcome
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient
import kotlin.math.min
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeMark
import kotlin.time.TimeSource

/**
 * Manages a live connection to one desktop computer: authentication, reconnection with backoff,
 * profile/image state, folder navigation, and per-button press status feedback.
 */
class DeckSession(
    val computer: Computer,
    credential: Credential,
    private val deviceName: String,
    private val scope: CoroutineScope,
    private val hostResolver: HostResolver = HostResolver.None,
    private val baseClient: OkHttpClient = DeckConnection.defaultClient,
    private val timeSource: TimeSource = TimeSource.Monotonic,
    private val onWelcome: (Welcome) -> Unit = {},
) {
    sealed interface Credential {
        data class Token(val value: String) : Credential
        data class PairingCode(val value: String) : Credential
    }

    sealed interface State {
        data object Connecting : State
        data object Connected : State
        data object Reconnecting : State
        data class Failed(val failure: Failure) : State
    }

    sealed class Failure : Exception() {
        data object Unreachable : Failure()
        data object Incompatible : Failure()
        data object PairingCodeInvalid : Failure()
        data object TokenInvalid : Failure()
    }

    sealed interface PressStatus {
        data object Running : PressStatus
        data object Succeeded : PressStatus
        data class Failed(val message: String?) : PressStatus
    }

    data class Level(
        val id: String,
        val pages: List<Page>,
    )

    data class Grid(
        val columns: Int,
        val rows: Int,
    ) {
        val cells: Int get() = columns * rows

        companion object {
            val Standard = Grid(columns = 5, rows = 3)
            private val Sides = 1..16

            fun from(size: GridSize?): Grid {
                if (size == null || size.columns !in Sides || size.rows !in Sides) return Standard
                return Grid(columns = size.columns, rows = size.rows)
            }
        }
    }

    data class Snapshot(
        val state: State = State.Connecting,
        val profile: Profile? = null,
        val grid: Grid = Grid.Standard,
        val images: Map<String, ByteArray> = emptyMap(),
        val statuses: Map<String, PressStatus> = emptyMap(),
        val folderPath: List<String> = emptyList(),
        val announcedProfile: String? = null,
    ) {
        val levels: List<Level>
            get() {
                val currentProfile = profile ?: return emptyList()
                val result = mutableListOf(Level(id = currentProfile.id, pages = currentProfile.pages))
                for (folderId in folderPath) {
                    val folderButton = result.last().pages
                        .asSequence()
                        .flatMap { it.buttons.asSequence() }
                        .firstOrNull { it.id == folderId && it.folder != null }
                        ?: break
                    result += Level(id = folderButton.id, pages = folderButton.folder!!.pages)
                }
                return result
            }
    }

    private data class PendingPress(
        val buttonId: String,
        val startedAt: TimeMark,
    )

    private val _snapshot = MutableStateFlow(Snapshot())
    val snapshot: StateFlow<Snapshot> = _snapshot.asStateFlow()

    private var credential: Credential = credential
    private var runner: Job? = null
    private var connection: DeckConnection? = null
    private var nextPressId: Int = 0
    private val pending = HashMap<Int, PendingPress>()
    private val latest = HashMap<String, Int>()
    private val timers = HashMap<String, Job>()
    private var announcementJob: Job? = null

    fun start() {
        if (runner != null) return
        _snapshot.update { it.copy(state = State.Connecting) }
        runner = scope.launch { run() }
    }

    fun stop() {
        runner?.cancel()
        runner = null
        connection?.close()
        connection = null
        announcementJob?.cancel()
        announcementJob = null
        clearPresses()
    }

    fun openFolder(buttonId: String) {
        val top = _snapshot.value.levels.lastOrNull() ?: return
        val hasFolder = top.pages.any { page ->
            page.buttons.any { it.id == buttonId && it.folder != null }
        }
        if (!hasFolder) return
        _snapshot.update { it.copy(folderPath = it.folderPath + buttonId) }
    }

    fun closeFolder() {
        _snapshot.update { current ->
            if (current.folderPath.isEmpty()) current
            else current.copy(folderPath = current.folderPath.dropLast(1))
        }
    }

    fun press(buttonId: String) {
        val activeConnection = connection
        if (_snapshot.value.state != State.Connected || activeConnection == null) return

        nextPressId += 1
        val pressId = nextPressId
        pending[pressId] = PendingPress(buttonId = buttonId, startedAt = timeSource.markNow())
        latest[buttonId] = pressId
        _snapshot.update { it.copy(statuses = it.statuses - buttonId) }

        timers.remove(buttonId)?.cancel()
        timers[buttonId] = scope.launch {
            delay(SLOW_PRESS)
            if (latest[buttonId] == pressId) {
                _snapshot.update { it.copy(statuses = it.statuses + (buttonId to PressStatus.Running)) }
            }
        }

        val message = PhoneMessage(press = Press(press_id = pressId, button_id = buttonId))
        try {
            activeConnection.send(message)
        } catch (_: Throwable) {
            // Connection reader loop will observe closure and trigger reconnect.
        }
    }

    private suspend fun run() {
        var attempt = 0
        while (true) {
            try {
                serve(onReset = { attempt = 0 })
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: Failure) {
                end(failure)
                return
            } catch (_: Throwable) {
                if (credential is Credential.PairingCode) {
                    end(Failure.Unreachable)
                    return
                }
            }

            connection = null
            clearPresses()
            _snapshot.update { current ->
                if (current.state == State.Connected) current.copy(state = State.Reconnecting)
                else current
            }
            attempt += 1
            val backoffSeconds = min(1 shl min(attempt - 1, 3), 5)
            delay(backoffSeconds.seconds)
        }
    }

    private suspend fun serve(onReset: () -> Unit) {
        val opened = DeckConnection.open(
            computer = computer,
            hostResolver = hostResolver,
            baseClient = baseClient,
        )
        connection = opened
        try {
            opened.send(PhoneMessage(hello = buildHello()))
            val welcome = receiveWelcome(opened)
            if (welcome.issued_token.isNotEmpty()) {
                credential = Credential.Token(welcome.issued_token)
            }
            _snapshot.update { it.copy(state = State.Connected, images = emptyMap()) }
            onReset()
            onWelcome(welcome)

            while (true) {
                handle(opened.receive())
            }
        } finally {
            opened.close()
            if (connection === opened) {
                connection = null
            }
        }
    }

    private fun buildHello(): Hello = when (val cred = credential) {
        is Credential.Token -> Hello(device_name = deviceName, token = cred.value)
        is Credential.PairingCode -> Hello(device_name = deviceName, pairing_code = cred.value)
    }

    private suspend fun receiveWelcome(connection: DeckConnection): Welcome =
        withTimeout(WELCOME_TIMEOUT) {
            val message = connection.receive()
            when {
                message.welcome != null -> message.welcome
                message.rejected != null -> {
                    if (credential is Credential.PairingCode) throw Failure.PairingCodeInvalid
                    throw Failure.TokenInvalid
                }
                else -> throw ConnectionError.UnexpectedMessage()
            }
        }

    private fun handle(message: DesktopMessage) {
        message.show_profile?.let { show(it) }
        message.press_result?.let { complete(it) }
    }

    private fun show(message: ShowProfile) {
        val incomingProfile = message.profile ?: return
        val newImages = if (message.images.isEmpty()) {
            emptyMap()
        } else {
            message.images.mapValues { it.value.toByteArray() }
        }
        val previousId = _snapshot.value.profile?.id
        val nextGrid = Grid.from(message.grid)

        _snapshot.update { current ->
            val mergedImages = if (newImages.isEmpty()) current.images else current.images + newImages
            val tentative = current.copy(
                profile = incomingProfile,
                grid = nextGrid,
                images = mergedImages,
                folderPath = if (previousId == incomingProfile.id) current.folderPath else emptyList(),
            )
            if (previousId == incomingProfile.id) {
                tentative.copy(folderPath = tentative.folderPath.take((tentative.levels.size - 1).coerceAtLeast(0)))
            } else {
                tentative
            }
        }

        if (previousId != null && previousId != incomingProfile.id) {
            announce(incomingProfile.name)
        }
    }

    private fun complete(result: PressResult) {
        val press = pending.remove(result.press_id) ?: return
        if (latest[press.buttonId] != result.press_id) return

        val buttonId = press.buttonId
        latest.remove(buttonId)
        timers.remove(buttonId)?.cancel()

        val status: PressStatus? = when {
            !result.ok -> PressStatus.Failed(result.error_message.ifEmpty { null })
            press.startedAt.elapsedNow() > SLOW_PRESS -> PressStatus.Succeeded
            else -> null
        }

        _snapshot.update { current ->
            val updated = if (status == null) current.statuses - buttonId else current.statuses + (buttonId to status)
            current.copy(statuses = updated)
        }

        if (status != null) {
            val clearDelay = if (result.ok) SUCCEEDED_DISPLAY else FAILED_DISPLAY
            timers[buttonId] = scope.launch {
                delay(clearDelay)
                _snapshot.update { it.copy(statuses = it.statuses - buttonId) }
            }
        }
    }

    private fun announce(name: String) {
        _snapshot.update { it.copy(announcedProfile = name) }
        announcementJob?.cancel()
        announcementJob = scope.launch {
            delay(ANNOUNCEMENT_DISPLAY)
            _snapshot.update { it.copy(announcedProfile = null) }
        }
    }

    private fun end(failure: Failure) {
        connection?.close()
        connection = null
        clearPresses()
        _snapshot.update { it.copy(state = State.Failed(failure)) }
    }

    private fun clearPresses() {
        timers.values.forEach { it.cancel() }
        timers.clear()
        pending.clear()
        latest.clear()
        _snapshot.update { it.copy(statuses = emptyMap()) }
    }

    companion object {
        val SLOW_PRESS: Duration = 300.milliseconds
        private val WELCOME_TIMEOUT: Duration = 10.seconds
        private val SUCCEEDED_DISPLAY: Duration = 1500.milliseconds
        private val FAILED_DISPLAY: Duration = 4.seconds
        private val ANNOUNCEMENT_DISPLAY: Duration = 2.seconds
    }
}
