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
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okio.ByteString
import kotlin.math.min
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeMark
import kotlin.time.TimeSource

/**
 * Manages a live connection to one desktop computer: authentication, network-aware reconnection
 * with interruptible backoff, disk snapshot caching, profile/image state, folder navigation,
 * and per-button press status feedback.
 */
class DeckSession internal constructor(
    computer: Computer,
    credential: Credential,
    private val deviceName: String,
    private val scope: CoroutineScope,
    private val snapshotStore: DeckSnapshotStore = DeckSnapshotStore.None,
    private val networkMonitor: NetworkMonitor = NetworkMonitor.AlwaysOnline,
    private val timings: Timings = Timings.Live,
    private val timeSource: TimeSource = TimeSource.Monotonic,
    initialSnapshot: ShowProfile? = null,
    private val transportFactory: suspend (Computer) -> DeckTransport,
    private val onWelcome: (Computer, Welcome) -> Unit = { _, _ -> },
) {
    constructor(
        computer: Computer,
        credential: Credential,
        deviceName: String,
        scope: CoroutineScope,
        hostResolver: HostResolver = HostResolver.None,
        snapshotStore: DeckSnapshotStore = DeckSnapshotStore.None,
        networkMonitor: NetworkMonitor = NetworkMonitor.AlwaysOnline,
        baseClient: OkHttpClient = DeckConnection.defaultClient,
        timeSource: TimeSource = TimeSource.Monotonic,
        initialSnapshot: ShowProfile? = null,
        onWelcome: (Computer, Welcome) -> Unit = { _, _ -> },
    ) : this(
        computer = computer,
        credential = credential,
        deviceName = deviceName,
        scope = scope,
        snapshotStore = snapshotStore,
        networkMonitor = networkMonitor,
        timings = Timings.Live,
        timeSource = timeSource,
        initialSnapshot = initialSnapshot,
        transportFactory = { target ->
            DeckConnection.open(
                computer = target,
                hostResolver = hostResolver,
                baseClient = baseClient,
            )
        },
        onWelcome = onWelcome,
    )

    sealed interface Credential {
        data class Token(val value: String) : Credential
        data class PairingCode(val value: String) : Credential
    }

    sealed interface State {
        data object Connecting : State
        data object Connected : State
        data object Reconnecting : State
        data object Offline : State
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
        data class Failed(val failure: PressFailure) : PressStatus
    }

    sealed interface PressFailure {
        data class Reported(val message: String?) : PressFailure

        /** The connection was lost before the result came, so the action may or may not have run. */
        data object Unconfirmed : PressFailure
    }

    data class FailureNotice(
        val buttonId: String,
        val title: String,
        val failure: PressFailure,
    )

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

    internal data class Timings(
        val slowPress: Duration = SLOW_PRESS,
        val welcomeTimeout: Duration = 10.seconds,
        val succeededDisplay: Duration = 1500.milliseconds,
        val failedDisplay: Duration = 4.seconds,
        val announcementDisplay: Duration = 2.seconds,
        val offlineRetryDelay: Duration = 5.seconds,
        val outOfReachDelay: Duration = 15.seconds,
        val screenHold: Duration = 3.minutes,
        val backoffBaseSeconds: Int = 1,
        val backoffMaxSeconds: Int = 5,
    ) {
        companion object {
            val Live = Timings()
        }
    }

    data class Snapshot(
        val state: State = State.Connecting,
        val profile: Profile? = null,
        val grid: Grid = Grid.Standard,
        val images: Map<String, ByteString> = emptyMap(),
        val statuses: Map<String, PressStatus> = emptyMap(),
        val folderPath: List<String> = emptyList(),
        val announcedProfile: String? = null,
        val failureNotice: FailureNotice? = null,
        /** The computer has not been reached for a while, though the session keeps trying. */
        val isOutOfReach: Boolean = false,
        /** Connected now, or lost the connection only a few minutes ago. */
        val isRecentlyConnected: Boolean = false,
    ) {
        val levels: List<Level> = buildLevels(profile, folderPath)

        companion object {
            private fun buildLevels(profile: Profile?, folderPath: List<String>): List<Level> {
                if (profile == null) return emptyList()
                val result = ArrayList<Level>(folderPath.size + 1)
                result += Level(id = profile.id, pages = profile.pages)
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
    }

    private data class PendingPress(
        val buttonId: String,
        val startedAt: TimeMark,
    )

    /** Carries the name and addresses the desktop last greeted with. */
    @Volatile
    var computer: Computer = computer
        private set

    private val lock = Any()
    private val wakeupSignal = Channel<Unit>(Channel.CONFLATED)

    private val _snapshot = MutableStateFlow(
        if (credential is Credential.Token && initialSnapshot?.profile != null) {
            Snapshot(
                state = State.Connecting,
                profile = initialSnapshot.profile,
                grid = Grid.from(initialSnapshot.grid),
                images = initialSnapshot.images,
            )
        } else {
            Snapshot()
        },
    )
    val snapshot: StateFlow<Snapshot> = _snapshot.asStateFlow()

    @Volatile
    private var credential: Credential = credential
    @Volatile
    private var isNetworkAvailable: Boolean = true
    private var networkKey: String? = null

    private var runner: Job? = null
    private var monitorJob: Job? = null
    private var sendJob: Job? = null
    private var sendChannel: Channel<PhoneMessage>? = null
    private var connection: DeckTransport? = null

    private var nextPressId: Int = 0
    private val pending = HashMap<Int, PendingPress>()
    private val latest = HashMap<String, Int>()
    private val timers = HashMap<String, Job>()
    private var announcementJob: Job? = null
    private var failureNoticeJob: Job? = null
    private var outOfReachJob: Job? = null
    private var screenHoldJob: Job? = null

    fun start() {
        synchronized(lock) {
            if (runner != null) return
            val initialState = if (isNetworkAvailable) State.Connecting else State.Offline
            _snapshot.update { it.copy(state = initialState) }
            startNetworkMonitorLocked()
            startOutOfReachCountdownLocked()
            runner = scope.launch { run() }
        }
    }

    fun stop() {
        val jobsToCancel = ArrayList<Job>()
        synchronized(lock) {
            runner?.let { jobsToCancel += it }
            runner = null
            monitorJob?.let { jobsToCancel += it }
            monitorJob = null
            announcementJob?.let { jobsToCancel += it }
            announcementJob = null
            failureNoticeJob?.let { jobsToCancel += it }
            failureNoticeJob = null
            tearDownConnectionLocked()?.let { jobsToCancel += it }
            jobsToCancel += clearPressesLocked()
        }
        jobsToCancel.forEach { it.cancel() }
        resetReach()
        wakeBackoff()
        _snapshot.update {
            it.copy(
                announcedProfile = null,
                failureNotice = null,
                statuses = emptyMap(),
            )
        }
    }

    /** Wakes an active reconnect backoff immediately, or restarts from a failed/stopped state. */
    fun retry() {
        val state = _snapshot.value.state
        val hasRunner = synchronized(lock) { runner != null }
        when {
            state is State.Failed -> {
                stop()
                start()
            }
            !hasRunner -> start()
            else -> wakeBackoff()
        }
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
        val pressId: Int
        val channel: Channel<PhoneMessage>
        val slowDelay = timings.slowPress
        val previousTimer: Job?
        val clearNoticeJob: Job?

        synchronized(lock) {
            val activeChannel = sendChannel
            if (_snapshot.value.state != State.Connected || activeChannel == null) return
            channel = activeChannel
            nextPressId = if (nextPressId == Int.MAX_VALUE) 1 else nextPressId + 1
            pressId = nextPressId
            pending[pressId] = PendingPress(buttonId = buttonId, startedAt = timeSource.markNow())
            latest[buttonId] = pressId
            previousTimer = timers.remove(buttonId)
            timers[buttonId] = scope.launch {
                delay(slowDelay)
                val stillLatest = synchronized(lock) { latest[buttonId] == pressId }
                if (stillLatest) {
                    _snapshot.update { it.copy(statuses = it.statuses + (buttonId to PressStatus.Running)) }
                }
            }
            clearNoticeJob = if (_snapshot.value.failureNotice?.buttonId == buttonId) {
                failureNoticeJob.also { failureNoticeJob = null }
            } else {
                null
            }
        }

        previousTimer?.cancel()
        clearNoticeJob?.cancel()
        _snapshot.update { current ->
            current.copy(
                statuses = current.statuses - buttonId,
                failureNotice = if (current.failureNotice?.buttonId == buttonId) null else current.failureNotice,
            )
        }

        val message = PhoneMessage(press = Press(press_id = pressId, button_id = buttonId))
        channel.trySend(message)
    }

    private fun startNetworkMonitorLocked() {
        if (monitorJob != null) return
        monitorJob = scope.launch {
            var previous: NetworkAvailability? = null
            networkMonitor.updates().collect { availability ->
                val changed = previous != availability
                previous = availability
                handleNetworkChange(availability, changed = changed)
            }
        }
    }

    private fun handleNetworkChange(availability: NetworkAvailability, changed: Boolean) {
        isNetworkAvailable = availability.isSatisfied
        if (!changed) return
        if (availability is NetworkAvailability.Satisfied) {
            val switched = networkKey != null && networkKey != availability.networkKey
            networkKey = availability.networkKey
            // A socket opened on the previous network is not to be trusted: connect again at once.
            if (switched && _snapshot.value.state == State.Connected) {
                synchronized(lock) { connection?.close() }
            }
        }
        if (!availability.isSatisfied) {
            _snapshot.update { current ->
                if (current.state == State.Connecting || current.state == State.Reconnecting) {
                    current.copy(state = State.Offline)
                } else {
                    current
                }
            }
            return
        }
        if (_snapshot.value.state == State.Offline) {
            _snapshot.update {
                it.copy(state = if (it.profile == null) State.Connecting else State.Reconnecting)
            }
            resetReach()
            synchronized(lock) { startOutOfReachCountdownLocked() }
        }
        wakeBackoff()
    }

    private suspend fun run() {
        hydrateFromCacheIfNeeded()

        var attempt = 0
        while (true) {
            if (!isNetworkAvailable) {
                _snapshot.update { it.copy(state = State.Offline) }
                sleepBackoff(timings.offlineRetryDelay)
                continue
            }

            try {
                serve(onReset = { attempt = 0 })
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: Failure) {
                end(failure)
                return
            } catch (_: Throwable) {
                currentCoroutineContext().ensureActive()
                if (credential is Credential.PairingCode) {
                    end(Failure.Unreachable)
                    return
                }
            }

            tearDownConnection()
            if (_snapshot.value.state == State.Connected) {
                failPendingPresses()
                synchronized(lock) {
                    startOutOfReachCountdownLocked()
                    startScreenReleaseLocked()
                }
            }
            _snapshot.update { current ->
                when {
                    !isNetworkAvailable -> current.copy(state = State.Offline)
                    current.state == State.Connected || current.profile != null ->
                        current.copy(state = State.Reconnecting)
                    else -> current
                }
            }

            attempt += 1
            val shift = min(attempt - 1, 3)
            val delaySeconds = min(timings.backoffBaseSeconds shl shift, timings.backoffMaxSeconds)
            sleepBackoff(delaySeconds.seconds)
        }
    }

    private suspend fun hydrateFromCacheIfNeeded() {
        if (credential !is Credential.Token || _snapshot.value.profile != null) return
        val cached = snapshotStore.load(computer.id) ?: return
        val cachedProfile = cached.profile ?: return
        _snapshot.update { current ->
            if (current.profile != null) current
            else current.copy(
                profile = cachedProfile,
                grid = Grid.from(cached.grid),
                images = cached.images,
            )
        }
    }

    private suspend fun sleepBackoff(duration: Duration) {
        // Drain any stale wakeup emitted while we weren't sleeping.
        while (wakeupSignal.tryReceive().isSuccess) {
            // no-op
        }
        withTimeoutOrNull(duration) {
            wakeupSignal.receive()
        }
    }

    private fun wakeBackoff() {
        wakeupSignal.trySend(Unit)
    }

    private suspend fun serve(onReset: () -> Unit) {
        val opened = transportFactory(computer)
        synchronized(lock) {
            connection = opened
        }
        try {
            dropUnusedImages()
            opened.send(PhoneMessage(hello = buildHello()))
            val welcome = receiveWelcome(opened)
            if (welcome.issued_token.isNotEmpty()) {
                credential = Credential.Token(welcome.issued_token)
            }
            adopt(welcome)
            synchronized(lock) { startSendLoopLocked(opened) }
            resetReach()
            _snapshot.update { it.copy(state = State.Connected, isRecentlyConnected = true) }
            onReset()
            onWelcome(computer, welcome)

            while (true) {
                handle(opened.receive())
            }
        } finally {
            opened.close()
            val toCancel = synchronized(lock) {
                if (connection === opened) tearDownConnectionLocked() else null
            }
            toCancel?.cancel()
        }
    }

    private fun startSendLoopLocked(transport: DeckTransport) {
        sendChannel?.close()
        sendJob?.cancel()
        val channel = Channel<PhoneMessage>(Channel.UNLIMITED)
        sendChannel = channel
        sendJob = scope.launch {
            for (message in channel) {
                try {
                    transport.send(message)
                } catch (cancel: CancellationException) {
                    throw cancel
                } catch (_: Throwable) {
                    transport.close()
                    return@launch
                }
            }
        }
    }

    private fun tearDownConnection() {
        val toCancel = synchronized(lock) { tearDownConnectionLocked() }
        toCancel?.cancel()
    }

    private fun tearDownConnectionLocked(): Job? {
        sendChannel?.close()
        sendChannel = null
        val job = sendJob
        sendJob = null
        connection?.close()
        connection = null
        return job
    }

    private fun buildHello(): Hello {
        val held = _snapshot.value.images.keys.toList()
        return when (val cred = credential) {
            is Credential.Token -> Hello(device_name = deviceName, token = cred.value, image_ids = held)
            is Credential.PairingCode -> Hello(device_name = deviceName, pairing_code = cred.value, image_ids = held)
        }
    }

    /** Only between connections: a desktop counts on the phone keeping every image it sent or was told about. */
    private fun dropUnusedImages() {
        _snapshot.update { current ->
            val used = referencedImageIds(current.profile?.pages.orEmpty())
            current.copy(images = current.images.filterKeys { it in used })
        }
    }

    private suspend fun receiveWelcome(transport: DeckTransport): Welcome {
        val message = withTimeoutOrNull(timings.welcomeTimeout) { transport.receive() }
            ?: throw ConnectionError.Unreachable()
        return when {
            message.welcome != null -> message.welcome
            message.rejected != null -> {
                if (credential is Credential.PairingCode) throw Failure.PairingCodeInvalid
                throw Failure.TokenInvalid
            }
            else -> throw ConnectionError.UnexpectedMessage()
        }
    }

    private fun adopt(welcome: Welcome) {
        val named = computer.copy(name = welcome.desktop_name)
        computer = if (welcome.hosts.isNotEmpty() && welcome.port in 1..65535) {
            named.copy(hosts = welcome.hosts, port = welcome.port)
        } else {
            named
        }
    }

    private fun handle(message: DesktopMessage) {
        message.show_profile?.let { show(it) }
        message.press_result?.let { complete(it) }
    }

    private fun show(message: ShowProfile) {
        val incomingProfile = message.profile ?: return
        val previousId = _snapshot.value.profile?.id
        val nextGrid = Grid.from(message.grid)

        var mergedImagesForCache: Map<String, ByteString> = emptyMap()
        _snapshot.update { current ->
            val nextImages = current.images + message.images
            mergedImagesForCache = nextImages
            val tentative = current.copy(
                profile = incomingProfile,
                grid = nextGrid,
                images = nextImages,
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

        persistSnapshot(
            profile = incomingProfile,
            grid = message.grid,
            allImages = mergedImagesForCache,
        )
    }

    private fun persistSnapshot(
        profile: Profile,
        grid: GridSize?,
        allImages: Map<String, ByteString>,
    ) {
        if (snapshotStore === DeckSnapshotStore.None) return
        val referenced = referencedImageIds(profile.pages)
        val keptImages = allImages.filterKeys { it in referenced }
        val snapshot = ShowProfile(
            profile = profile,
            images = keptImages,
            grid = grid,
        )
        scope.launch {
            snapshotStore.save(snapshot, computer.id)
        }
    }

    private fun referencedImageIds(pages: List<Page>): Set<String> {
        val ids = HashSet<String>()
        fun walk(list: List<Page>) {
            for (page in list) {
                for (button in page.buttons) {
                    if (button.image_id.isNotEmpty()) ids += button.image_id
                    button.folder?.let { walk(it.pages) }
                }
            }
        }
        walk(pages)
        return ids
    }

    private fun complete(result: PressResult) {
        val press = synchronized(lock) {
            val press = pending.remove(result.press_id) ?: return
            if (latest[press.buttonId] != result.press_id) return
            press
        }
        val status = when {
            !result.ok -> PressStatus.Failed(PressFailure.Reported(result.error_message.ifEmpty { null }))
            press.startedAt.elapsedNow() > timings.slowPress -> PressStatus.Succeeded
            else -> null
        }
        settle(press.buttonId, status)
    }

    private fun failPendingPresses() {
        val lost = synchronized(lock) {
            val lost = pending.filter { (pressId, press) -> latest[press.buttonId] == pressId }
                .toSortedMap()
                .values
                .map { it.buttonId }
            pending.clear()
            lost
        }
        lost.forEach { settle(it, PressStatus.Failed(PressFailure.Unconfirmed)) }
    }

    /** Ends the latest press of a button, showing its outcome for a moment. */
    private fun settle(buttonId: String, status: PressStatus?) {
        val previousTimer = synchronized(lock) {
            latest.remove(buttonId)
            val previous = timers.remove(buttonId)
            if (status != null) {
                val clearDelay = if (status is PressStatus.Failed) timings.failedDisplay else timings.succeededDisplay
                timers[buttonId] = scope.launch {
                    delay(clearDelay)
                    _snapshot.update { it.copy(statuses = it.statuses - buttonId) }
                }
            }
            previous
        }
        previousTimer?.cancel()
        _snapshot.update { current ->
            val updated = if (status == null) current.statuses - buttonId else current.statuses + (buttonId to status)
            current.copy(statuses = updated)
        }
        if (status is PressStatus.Failed) {
            showFailureNotice(buttonId, status.failure)
        }
    }

    private fun showFailureNotice(buttonId: String, failure: PressFailure) {
        val title = buttonTitle(buttonId).orEmpty()
        val notice = FailureNotice(buttonId = buttonId, title = title, failure = failure)
        val previousJob = synchronized(lock) {
            val old = failureNoticeJob
            failureNoticeJob = scope.launch {
                delay(timings.failedDisplay)
                _snapshot.update { current ->
                    if (current.failureNotice == notice) current.copy(failureNotice = null) else current
                }
            }
            old
        }
        previousJob?.cancel()
        _snapshot.update { it.copy(failureNotice = notice) }
    }

    private fun buttonTitle(buttonId: String): String? {
        fun search(pages: List<Page>): String? {
            for (page in pages) {
                for (button in page.buttons) {
                    if (button.id == buttonId) return button.title
                    button.folder?.let { folder ->
                        search(folder.pages)?.let { return it }
                    }
                }
            }
            return null
        }
        val profile = _snapshot.value.profile ?: return null
        return search(profile.pages)
    }

    private fun announce(name: String) {
        val previousJob = synchronized(lock) {
            val old = announcementJob
            announcementJob = scope.launch {
                delay(timings.announcementDisplay)
                _snapshot.update { it.copy(announcedProfile = null) }
            }
            old
        }
        previousJob?.cancel()
        _snapshot.update { it.copy(announcedProfile = name) }
    }

    private fun end(failure: Failure) {
        tearDownConnection()
        clearPresses()
        resetReach()
        if (failure == Failure.TokenInvalid && snapshotStore !== DeckSnapshotStore.None) {
            scope.launch { snapshotStore.remove(computer.id) }
        }
        _snapshot.update { it.copy(state = State.Failed(failure)) }
    }

    private fun startOutOfReachCountdownLocked() {
        if (outOfReachJob != null) return
        outOfReachJob = scope.launch {
            delay(timings.outOfReachDelay)
            _snapshot.update { it.copy(isOutOfReach = true) }
        }
    }

    private fun startScreenReleaseLocked() {
        screenHoldJob = scope.launch {
            delay(timings.screenHold)
            _snapshot.update { it.copy(isRecentlyConnected = false) }
        }
    }

    private fun resetReach() {
        val jobs = synchronized(lock) {
            val jobs = listOfNotNull(outOfReachJob, screenHoldJob)
            outOfReachJob = null
            screenHoldJob = null
            jobs
        }
        jobs.forEach { it.cancel() }
        _snapshot.update { it.copy(isOutOfReach = false, isRecentlyConnected = false) }
    }

    private fun clearPresses() {
        val jobs = synchronized(lock) { clearPressesLocked() }
        jobs.forEach { it.cancel() }
        _snapshot.update { it.copy(statuses = emptyMap()) }
    }

    private fun clearPressesLocked(): List<Job> {
        val jobs = timers.values.toList()
        timers.clear()
        pending.clear()
        latest.clear()
        return jobs
    }

    companion object {
        val SLOW_PRESS: Duration = 300.milliseconds
    }
}
