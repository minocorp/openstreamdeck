package ai.minocorp.openstreamdeck.kit

import deck.v1.Button
import deck.v1.DesktopMessage
import deck.v1.Folder
import deck.v1.GridSize
import deck.v1.Page
import deck.v1.PhoneMessage
import deck.v1.PressResult
import deck.v1.Profile
import deck.v1.Rejected
import deck.v1.ShowProfile
import deck.v1.Welcome
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TestTimeSource

@OptIn(ExperimentalCoroutinesApi::class)
class DeckSessionTest {

    private class FakeTransport : DeckTransport {
        val sent = mutableListOf<PhoneMessage>()
        private val incoming = Channel<DesktopMessage>(Channel.UNLIMITED)
        var closed: Boolean = false
            private set

        fun push(message: DesktopMessage) {
            incoming.trySend(message)
        }

        fun failIncoming(error: Throwable = ConnectionError.Closed()) {
            incoming.close(error)
        }

        override suspend fun send(message: PhoneMessage) {
            if (closed) throw ConnectionError.Closed()
            sent += message
        }

        override suspend fun receive(): DesktopMessage = incoming.receive()

        override fun close() {
            closed = true
            incoming.close()
        }
    }

    private class MemorySnapshotStore : DeckSnapshotStore {
        val entries = mutableMapOf<String, ShowProfile>()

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

    private val testComputer = Computer(
        id = "0123456789abcdef0123456789abcdef",
        name = "Studio PC",
        hosts = listOf("127.0.0.1"),
        port = 33250,
        fingerprint = ByteArray(32) { 1 },
    )

    @Test
    fun hydratesCachePreservesImagesAcrossReconnectAndPrunesUnusedOnSave() = runTest {
        val store = MemorySnapshotStore()
        val cachedSnapshot = ShowProfile(
            profile = sampleProfile(title = "Cached"),
            images = mapOf("img_1" to byteArrayOf(9, 8, 7).toByteString()),
            grid = GridSize(columns = 6, rows = 4),
        )
        store.entries[testComputer.id] = cachedSnapshot

        val transports = ArrayDeque<FakeTransport>()
        val firstTransport = FakeTransport()
        val secondTransport = FakeTransport()
        transports += firstTransport
        transports += secondTransport

        val session = DeckSession(
            computer = testComputer,
            credential = DeckSession.Credential.Token("tok_1"),
            deviceName = "Pixel",
            scope = backgroundScope,
            snapshotStore = store,
            initialSnapshot = cachedSnapshot,
            transportFactory = { transports.removeFirst() },
        )

        // Hydrated synchronously before start() so frame 0 already renders the cached deck.
        assertEquals("Cached", session.snapshot.value.profile?.pages?.first()?.buttons?.first()?.title)
        assertEquals(DeckSession.Grid(6, 4), session.snapshot.value.grid)
        assertNotNull(session.snapshot.value.images["img_1"])

        session.start()
        runCurrent()

        // First connect + Welcome must NOT wipe cached images before the first ShowProfile arrives.
        firstTransport.push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        runCurrent()
        assertEquals(DeckSession.State.Connected, session.snapshot.value.state)
        assertNotNull(session.snapshot.value.images["img_1"])

        // A ShowProfile adds its images to those held, and only referenced ones are saved to cache.
        firstTransport.push(
            DesktopMessage(
                show_profile = ShowProfile(
                    profile = sampleProfile(title = "Live"),
                    images = mapOf(
                        "img_1" to byteArrayOf(1, 2, 3).toByteString(),
                        "img_unused" to byteArrayOf(4, 5, 6).toByteString(),
                    ),
                    grid = GridSize(columns = 5, rows = 3),
                )
            )
        )
        runCurrent()
        assertEquals("Live", session.snapshot.value.profile?.pages?.first()?.buttons?.first()?.title)
        assertEquals(setOf("img_1"), store.entries[testComputer.id]?.images?.keys)

        // Incremental update merges new image without dropping img_1.
        firstTransport.push(
            DesktopMessage(
                show_profile = ShowProfile(
                    profile = sampleProfile(title = "Live 2"),
                    images = mapOf("img_2" to byteArrayOf(7, 7).toByteString()),
                    grid = GridSize(columns = 5, rows = 3),
                )
            )
        )
        runCurrent()
        assertTrue("img_1" in session.snapshot.value.images)
        assertTrue("img_2" in session.snapshot.value.images)

        // Connection drop transitions to Reconnecting and preserves cached visuals.
        firstTransport.failIncoming()
        runCurrent()
        assertEquals(DeckSession.State.Reconnecting, session.snapshot.value.state)
        assertNotNull(session.snapshot.value.profile)
        assertTrue("img_1" in session.snapshot.value.images)

        // After 1s backoff, reconnects on secondTransport; a resent image replaces the held one.
        advanceTimeBy(1_000)
        runCurrent()
        // Only images the deck still uses are kept, and the desktop is told not to send them again.
        assertEquals(listOf("img_1"), secondTransport.sent.first().hello!!.image_ids)
        secondTransport.push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        secondTransport.push(
            DesktopMessage(
                show_profile = ShowProfile(
                    profile = sampleProfile(title = "Fresh"),
                    images = mapOf("img_1" to byteArrayOf(5).toByteString()),
                    grid = GridSize(columns = 5, rows = 3),
                )
            )
        )
        runCurrent()
        assertEquals(DeckSession.State.Connected, session.snapshot.value.state)
        assertEquals(setOf("img_1"), session.snapshot.value.images.keys)

        session.stop()
    }

    @Test
    fun offlineTransitionsAndNetworkSwitchWakeBackoffImmediately() = runTest {
        val networkFlow = MutableSharedFlow<NetworkAvailability>(replay = 1)
        var attempts = 0
        var nextTransport: FakeTransport? = null

        val session = DeckSession(
            computer = testComputer,
            credential = DeckSession.Credential.Token("tok"),
            deviceName = "Pixel",
            scope = backgroundScope,
            networkMonitor = NetworkMonitor { networkFlow },
            transportFactory = {
                attempts += 1
                nextTransport ?: throw ConnectionError.Unreachable()
            },
        )

        networkFlow.emit(NetworkAvailability.Satisfied("wifi-1"))
        session.start()
        runCurrent()
        assertEquals(1, attempts)

        // Network drops -> Offline immediately.
        networkFlow.emit(NetworkAvailability.Unsatisfied)
        runCurrent()
        assertEquals(DeckSession.State.Offline, session.snapshot.value.state)

        // Network returns on a new interface -> immediately wakes backoff and connects.
        val liveTransport = FakeTransport()
        nextTransport = liveTransport
        networkFlow.emit(NetworkAvailability.Satisfied("wifi-2"))
        runCurrent()
        assertEquals(2, attempts)

        liveTransport.push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        runCurrent()
        assertEquals(DeckSession.State.Connected, session.snapshot.value.state)

        session.stop()
    }

    @Test
    fun manualRetryWakesBackoffAndRestartsFromFailedState() = runTest {
        var attempts = 0
        var mode = "unreachable"
        val transport = FakeTransport()

        val session = DeckSession(
            computer = testComputer,
            credential = DeckSession.Credential.Token("tok"),
            deviceName = "Pixel",
            scope = backgroundScope,
            transportFactory = {
                attempts += 1
                when (mode) {
                    "incompatible" -> throw DeckSession.Failure.Incompatible
                    "live" -> transport
                    else -> throw ConnectionError.Unreachable()
                }
            },
        )

        session.start()
        runCurrent()
        assertEquals(1, attempts)

        // While sleeping in backoff, retry() wakes immediately without waiting 1s.
        mode = "incompatible"
        session.retry()
        runCurrent()
        assertEquals(2, attempts)
        assertEquals(DeckSession.State.Failed(DeckSession.Failure.Incompatible), session.snapshot.value.state)

        // retry() from Failed restarts and connects.
        mode = "live"
        session.retry()
        runCurrent()
        assertEquals(3, attempts)
        transport.push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        runCurrent()
        assertEquals(DeckSession.State.Connected, session.snapshot.value.state)

        session.stop()
    }

    @Test
    fun pressFeedbackFailureNoticeAndClearOnRePress() = runTest {
        val timeSource = TestTimeSource()
        val transport = FakeTransport()

        val session = DeckSession(
            computer = testComputer,
            credential = DeckSession.Credential.Token("tok"),
            deviceName = "Pixel",
            scope = backgroundScope,
            timeSource = timeSource,
            transportFactory = { transport },
        )

        session.start()
        runCurrent()
        transport.push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        transport.push(
            DesktopMessage(
                show_profile = ShowProfile(
                    profile = sampleProfile(title = "Quick"),
                    grid = GridSize(columns = 5, rows = 3),
                )
            )
        )
        runCurrent()

        // Fast press (< 300ms) succeeds silently with no lingering status.
        session.press("b_quick")
        runCurrent()
        val quickId = transport.sent.last().press!!.press_id
        timeSource += 100.milliseconds
        transport.push(DesktopMessage(press_result = PressResult(press_id = quickId, ok = true)))
        runCurrent()
        assertNull(session.snapshot.value.statuses["b_quick"])

        // Slow press (> 300ms) shows Running then Succeeded, then clears after 1500ms.
        session.press("b_slow")
        runCurrent()
        val slowId = transport.sent.last().press!!.press_id
        advanceTimeBy(350)
        timeSource += 350.milliseconds
        runCurrent()
        assertEquals(DeckSession.PressStatus.Running, session.snapshot.value.statuses["b_slow"])
        transport.push(DesktopMessage(press_result = PressResult(press_id = slowId, ok = true)))
        runCurrent()
        assertEquals(DeckSession.PressStatus.Succeeded, session.snapshot.value.statuses["b_slow"])
        advanceTimeBy(1_500)
        runCurrent()
        assertNull(session.snapshot.value.statuses["b_slow"])

        // Failed press sets button status AND FailureNotice; re-pressing clears FailureNotice immediately.
        session.press("b_fail")
        runCurrent()
        val failId = transport.sent.last().press!!.press_id
        transport.push(
            DesktopMessage(
                press_result = PressResult(press_id = failId, ok = false, error_message = "exit 3")
            )
        )
        runCurrent()
        val exit3 = DeckSession.PressFailure.Reported("exit 3")
        assertEquals(DeckSession.PressStatus.Failed(exit3), session.snapshot.value.statuses["b_fail"])
        assertEquals(
            DeckSession.FailureNotice(buttonId = "b_fail", title = "Fail", failure = exit3),
            session.snapshot.value.failureNotice,
        )

        session.press("b_fail")
        runCurrent()
        assertNull(session.snapshot.value.failureNotice)
        assertNull(session.snapshot.value.statuses["b_fail"])

        session.stop()
    }

    @Test
    fun tokenInvalidRemovesCachedSnapshot() = runTest {
        val store = MemorySnapshotStore()
        store.entries[testComputer.id] = ShowProfile(profile = sampleProfile("Stale"))
        val transport = FakeTransport()

        val session = DeckSession(
            computer = testComputer,
            credential = DeckSession.Credential.Token("revoked"),
            deviceName = "Pixel",
            scope = backgroundScope,
            snapshotStore = store,
            transportFactory = { transport },
        )

        session.start()
        runCurrent()
        transport.push(DesktopMessage(rejected = Rejected(reason = Rejected.Reason.REASON_TOKEN_INVALID)))
        runCurrent()

        assertEquals(DeckSession.State.Failed(DeckSession.Failure.TokenInvalid), session.snapshot.value.state)
        assertNull(store.entries[testComputer.id])
    }

    @Test
    fun sendFailureClosesConnectionAndReconnects() = runTest {
        var attempts = 0
        val healthy = FakeTransport()

        val failOnPress = object : DeckTransport {
            private val incoming = Channel<DesktopMessage>(Channel.UNLIMITED)
            var closed = false

            fun push(message: DesktopMessage) {
                incoming.trySend(message)
            }

            override suspend fun send(message: PhoneMessage) {
                if (message.press != null) throw ConnectionError.Closed()
            }

            override suspend fun receive(): DesktopMessage = incoming.receive()

            override fun close() {
                closed = true
                incoming.close()
            }
        }

        val session = DeckSession(
            computer = testComputer,
            credential = DeckSession.Credential.Token("tok"),
            deviceName = "Pixel",
            scope = backgroundScope,
            transportFactory = {
                attempts += 1
                if (attempts == 1) failOnPress else healthy
            },
        )

        session.start()
        runCurrent()
        failOnPress.push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        runCurrent()
        assertEquals(DeckSession.State.Connected, session.snapshot.value.state)

        session.press("b_quick")
        runCurrent()
        assertTrue(failOnPress.closed)
        assertEquals(DeckSession.State.Reconnecting, session.snapshot.value.state)

        advanceTimeBy(1_000)
        runCurrent()
        healthy.push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        runCurrent()
        assertEquals(DeckSession.State.Connected, session.snapshot.value.state)

        session.stop()
    }

    @Test
    fun profileSwitchAnnouncesAndFolderTrimsOnEdit() = runTest {
        val transport = FakeTransport()
        val session = DeckSession(
            computer = testComputer,
            credential = DeckSession.Credential.Token("tok"),
            deviceName = "Pixel",
            scope = backgroundScope,
            transportFactory = { transport },
        )

        session.start()
        runCurrent()
        transport.push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        transport.push(DesktopMessage(show_profile = ShowProfile(profile = sampleProfile("Main"))))
        runCurrent()

        session.openFolder("b_tools")
        assertEquals(listOf("p_main", "b_tools"), session.snapshot.value.levels.map { it.id })

        // Removing the folder in an edit trims folderPath back to root without announcing.
        transport.push(
            DesktopMessage(
                show_profile = ShowProfile(
                    profile = Profile(
                        id = "p_main",
                        name = "Main",
                        pages = listOf(Page(buttons = listOf(Button(id = "b_quick", title = "Main", slot = 0)))),
                    )
                )
            )
        )
        runCurrent()
        assertEquals(listOf("p_main"), session.snapshot.value.levels.map { it.id })
        assertNull(session.snapshot.value.announcedProfile)

        // Switching to another profile announces and clears after 2s.
        transport.push(
            DesktopMessage(
                show_profile = ShowProfile(
                    profile = Profile(id = "p_other", name = "OBS", pages = listOf(Page()))
                )
            )
        )
        runCurrent()
        assertEquals("OBS", session.snapshot.value.announcedProfile)
        advanceTimeBy(2_000)
        runCurrent()
        assertNull(session.snapshot.value.announcedProfile)

        session.stop()
    }

    @Test
    fun aComputerThatNeverSendsTheWelcomeIsTriedAgain() = runTest {
        val transports = mutableListOf<FakeTransport>()
        val session = session { FakeTransport().also { transports += it } }

        session.start()
        advanceTimeBy(10_000 + 1_000)
        runCurrent()

        assertEquals(2, transports.size)
        assertTrue(transports.first().closed)
        session.stop()
    }

    @Test
    fun aComputerThatNeverAnswersIsTriedAgain() = runBlocking {
        val server = ServerSocket(0)
        val accepted = CopyOnWriteArrayList<Socket>()
        untilClosed {
            while (true) accepted += server.accept()
        }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        try {
            val session = DeckSession(
                computer = testComputer.copy(port = server.localPort),
                credential = DeckSession.Credential.Token("tok"),
                deviceName = "Pixel",
                scope = scope,
            )
            session.start()
            eventually(15.seconds) { accepted.size >= 2 }
            session.stop()
        } finally {
            scope.cancel()
            server.close()
            accepted.forEach { it.close() }
        }
    }

    @Test
    fun aPressCutOffByALostConnectionIsNotConfirmed() = runTest {
        val transport = FakeTransport()
        val session = connected(transport)

        session.press("b_slow")
        runCurrent()
        transport.failIncoming()
        runCurrent()

        val unconfirmed = DeckSession.PressStatus.Failed(DeckSession.PressFailure.Unconfirmed)
        assertEquals(unconfirmed, session.snapshot.value.statuses["b_slow"])
        assertEquals(DeckSession.PressFailure.Unconfirmed, session.snapshot.value.failureNotice?.failure)
        advanceTimeBy(4_000)
        runCurrent()
        assertNull(session.snapshot.value.statuses["b_slow"])
        session.stop()
    }

    @Test
    fun aPressIsForgottenWhenTheAppClosesTheConnection() = runTest {
        val session = connected(FakeTransport())

        session.press("b_slow")
        runCurrent()
        session.stop()
        runCurrent()

        assertEquals(emptyMap<String, DeckSession.PressStatus>(), session.snapshot.value.statuses)
        assertNull(session.snapshot.value.failureNotice)
    }

    @Test
    fun switchingNetworksReconnects() = runTest {
        val networks = MutableSharedFlow<NetworkAvailability>(replay = 1)
        val transports = mutableListOf<FakeTransport>()
        val session = session(NetworkMonitor { networks }) { FakeTransport().also { transports += it } }

        networks.emit(NetworkAvailability.Satisfied("wifi-1"))
        session.start()
        runCurrent()
        transports.last().push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        runCurrent()
        networks.emit(NetworkAvailability.Satisfied("wifi-2"))
        runCurrent()

        assertTrue(transports.first().closed)
        advanceTimeBy(1_000)
        runCurrent()
        assertEquals(2, transports.size)
        session.stop()
    }

    @Test
    fun saysWhenTheComputerStaysOutOfReachAndHoldsTheScreenOnlyForAWhile() = runTest {
        val transports = mutableListOf<FakeTransport>()
        var reachable = false
        val session = session {
            if (!reachable) throw ConnectionError.Unreachable()
            FakeTransport().also { transports += it }
        }

        session.start()
        advanceTimeBy(14_900)
        runCurrent()
        assertFalse(session.snapshot.value.isOutOfReach)
        assertFalse(session.snapshot.value.isRecentlyConnected)
        advanceTimeBy(200)
        runCurrent()
        assertTrue(session.snapshot.value.isOutOfReach)

        reachable = true
        session.retry()
        runCurrent()
        transports.last().push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        runCurrent()
        assertFalse(session.snapshot.value.isOutOfReach)
        assertTrue(session.snapshot.value.isRecentlyConnected)

        reachable = false
        transports.last().failIncoming()
        advanceTimeBy(15_100)
        runCurrent()
        assertTrue(session.snapshot.value.isOutOfReach)
        assertTrue(session.snapshot.value.isRecentlyConnected)
        advanceTimeBy(3 * 60_000)
        runCurrent()
        assertFalse(session.snapshot.value.isRecentlyConnected)
        session.stop()
    }

    @Test
    fun reconnectsWhereTheWelcomeSaysTheDesktopIs() = runTest {
        val targets = mutableListOf<Computer>()
        val transports = mutableListOf<FakeTransport>()
        val session = DeckSession(
            computer = testComputer,
            credential = DeckSession.Credential.Token("tok"),
            deviceName = "Pixel",
            scope = backgroundScope,
            transportFactory = { target ->
                targets += target
                FakeTransport().also { transports += it }
            },
        )

        session.start()
        runCurrent()
        transports.last().push(
            DesktopMessage(welcome = Welcome(desktop_name = "Studio", hosts = listOf("192.168.1.7"), port = 4000)),
        )
        transports.last().failIncoming()
        advanceTimeBy(1_000)
        runCurrent()
        assertEquals(listOf("192.168.1.7"), targets.last().hosts)
        assertEquals(4000, targets.last().port)

        // A desktop that does not say keeps the addresses the phone has.
        transports.last().push(DesktopMessage(welcome = Welcome(desktop_name = "Studio")))
        transports.last().failIncoming()
        advanceTimeBy(1_000)
        runCurrent()
        assertEquals(listOf("192.168.1.7"), targets.last().hosts)
        assertEquals(4000, targets.last().port)
        session.stop()
    }

    // --- Real TLS + WebSocket integration tests ---

    @Test
    fun noticesADeadConnectionWithinSecondsButNotARunningPress() = runBlocking {
        val heldCert = HeldCertificate.Builder()
            .commonName("openstreamdeck.local")
            .addSubjectAlternativeName("openstreamdeck.local")
            .build()
        val fingerprint = MessageDigest.getInstance("SHA-256").digest(heldCert.certificate.encoded)
        val server = MockWebServer()
        server.useHttps(HandshakeCertificates.Builder().heldCertificate(heldCert).build().sslSocketFactory())
        server.enqueue(
            MockResponse.Builder()
                .addHeader("Sec-WebSocket-Protocol", DeckConnection.SUBPROTOCOL)
                .webSocketUpgrade(object : WebSocketListener() {
                    override fun onOpen(webSocket: WebSocket, response: Response) {
                        webSocket.send(
                            DesktopMessage.ADAPTER.encodeByteString(
                                DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")),
                            ),
                        )
                    }
                })
                .build(),
        )
        server.start()
        val relay = Relay(server.port)

        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        try {
            val session = DeckSession(
                computer = testComputer.copy(port = relay.port, fingerprint = fingerprint),
                credential = DeckSession.Credential.Token("tok"),
                deviceName = "Pixel Test",
                scope = scope,
            )
            session.start()
            eventually(10.seconds) { session.snapshot.value.state == DeckSession.State.Connected }
            session.press("b_slow")

            delay(8.seconds)
            assertEquals(DeckSession.State.Connected, session.snapshot.value.state)
            assertEquals(DeckSession.PressStatus.Running, session.snapshot.value.statuses["b_slow"])

            relay.silence()
            eventually(8.seconds) {
                session.snapshot.value.statuses["b_slow"] ==
                    DeckSession.PressStatus.Failed(DeckSession.PressFailure.Unconfirmed)
            }
            session.stop()
        } finally {
            scope.cancel()
            relay.close()
            server.close()
        }
    }

    @Test
    fun detectsIncompatibleSubprotocolOverTls() = runBlocking {
        val heldCert = HeldCertificate.Builder()
            .commonName("openstreamdeck.local")
            .addSubjectAlternativeName("openstreamdeck.local")
            .build()
        val fingerprint = MessageDigest.getInstance("SHA-256").digest(heldCert.certificate.encoded)
        val server = MockWebServer()
        server.useHttps(HandshakeCertificates.Builder().heldCertificate(heldCert).build().sslSocketFactory())
        server.enqueue(
            MockResponse.Builder()
                .webSocketUpgrade(object : WebSocketListener() {
                    override fun onOpen(webSocket: WebSocket, response: Response) {
                        webSocket.close(1000, null)
                    }
                })
                .build()
        )
        server.start()

        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        try {
            val computer = Computer(
                id = "0123456789abcdef0123456789abcdef",
                name = "Old Desktop",
                hosts = listOf("127.0.0.1"),
                port = server.port,
                fingerprint = fingerprint,
            )
            val session = DeckSession(
                computer = computer,
                credential = DeckSession.Credential.Token("tok"),
                deviceName = "Pixel Test",
                scope = scope,
            )
            session.start()
            eventually { session.snapshot.value.state == DeckSession.State.Failed(DeckSession.Failure.Incompatible) }
            session.stop()
        } finally {
            scope.cancel()
            server.close()
        }
    }

    @Test
    fun reportsRejectedTokenAndUsesHostResolverOverTls() = runBlocking {
        val heldCert = HeldCertificate.Builder()
            .commonName("openstreamdeck.local")
            .addSubjectAlternativeName("openstreamdeck.local")
            .build()
        val fingerprint = MessageDigest.getInstance("SHA-256").digest(heldCert.certificate.encoded)
        val server = MockWebServer()
        server.useHttps(HandshakeCertificates.Builder().heldCertificate(heldCert).build().sslSocketFactory())
        server.enqueue(
            MockResponse.Builder()
                .addHeader("Sec-WebSocket-Protocol", DeckConnection.SUBPROTOCOL)
                .webSocketUpgrade(object : WebSocketListener() {
                    override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                        webSocket.send(
                            DesktopMessage.ADAPTER.encodeByteString(
                                DesktopMessage(rejected = Rejected(reason = Rejected.Reason.REASON_TOKEN_INVALID))
                            )
                        )
                        webSocket.close(1000, null)
                    }
                })
                .build()
        )
        server.start()

        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        try {
            val computer = Computer(
                id = "0123456789abcdef0123456789abcdef",
                name = "Desktop",
                hosts = emptyList(),
                port = server.port,
                fingerprint = fingerprint,
            )
            val session = DeckSession(
                computer = computer,
                credential = DeckSession.Credential.Token("bad"),
                deviceName = "Pixel Test",
                scope = scope,
                hostResolver = HostResolver { flowOf("127.0.0.1") },
            )
            session.start()
            eventually { session.snapshot.value.state == DeckSession.State.Failed(DeckSession.Failure.TokenInvalid) }
            session.stop()
        } finally {
            scope.cancel()
            server.close()
        }
    }

    @Test
    fun refusesMismatchedCertificateFingerprint() = runBlocking {
        val heldCert = HeldCertificate.Builder()
            .commonName("openstreamdeck.local")
            .addSubjectAlternativeName("openstreamdeck.local")
            .build()
        val server = MockWebServer()
        server.useHttps(HandshakeCertificates.Builder().heldCertificate(heldCert).build().sslSocketFactory())
        server.enqueue(
            MockResponse.Builder()
                .addHeader("Sec-WebSocket-Protocol", DeckConnection.SUBPROTOCOL)
                .webSocketUpgrade(object : WebSocketListener() {})
                .build()
        )
        server.start()

        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        try {
            val computer = Computer(
                id = "0123456789abcdef0123456789abcdef",
                name = "Desktop",
                hosts = listOf("127.0.0.1"),
                port = server.port,
                fingerprint = ByteArray(32),
            )
            val session = DeckSession(
                computer = computer,
                credential = DeckSession.Credential.PairingCode("ea832aad40dc11c54cd1a24003fd8632"),
                deviceName = "Pixel Test",
                scope = scope,
            )
            session.start()
            eventually { session.snapshot.value.state == DeckSession.State.Failed(DeckSession.Failure.Unreachable) }
            session.stop()
        } finally {
            scope.cancel()
            server.close()
        }
    }

    /** Passes bytes to the server until [silence], after which the connection stays open and says nothing. */
    private class Relay(private val target: Int) {
        private val server = ServerSocket(0)
        private val sockets = CopyOnWriteArrayList<Socket>()

        @Volatile
        private var silent = false
        val port: Int = server.localPort

        init {
            untilClosed {
                while (true) {
                    val phone = server.accept()
                    val desktop = Socket("127.0.0.1", target)
                    sockets += listOf(phone, desktop)
                    pump(phone, desktop)
                    pump(desktop, phone)
                }
            }
        }

        private fun pump(from: Socket, to: Socket) = untilClosed {
            val buffer = ByteArray(8192)
            while (true) {
                val count = from.getInputStream().read(buffer)
                if (count < 0) break
                if (!silent) to.getOutputStream().write(buffer, 0, count)
            }
        }

        fun silence() {
            silent = true
        }

        fun close() {
            server.close()
            sockets.forEach { it.close() }
        }
    }

    private fun TestScope.session(
        networkMonitor: NetworkMonitor = NetworkMonitor.AlwaysOnline,
        transport: () -> DeckTransport,
    ) = DeckSession(
        computer = testComputer,
        credential = DeckSession.Credential.Token("tok"),
        deviceName = "Pixel",
        scope = backgroundScope,
        networkMonitor = networkMonitor,
        transportFactory = { transport() },
    )

    private fun TestScope.connected(transport: FakeTransport): DeckSession {
        val session = session { transport }
        session.start()
        runCurrent()
        transport.push(DesktopMessage(welcome = Welcome(desktop_name = "Studio PC")))
        transport.push(DesktopMessage(show_profile = ShowProfile(profile = sampleProfile("Main"))))
        runCurrent()
        return session
    }

    private fun sampleProfile(title: String): Profile = Profile(
        id = "p_main",
        name = "Main",
        pages = listOf(
            Page(
                buttons = listOf(
                    Button(id = "b_quick", title = title, image_id = "img_1", slot = 0),
                    Button(id = "b_slow", title = "Slow", background_color = 0x1E6EF4, slot = 1),
                    Button(id = "b_fail", title = "Fail", background_color = 0xE9152D, slot = 2),
                    Button(
                        id = "b_tools",
                        title = "Tools",
                        slot = 3,
                        folder = Folder(
                            pages = listOf(
                                Page(buttons = listOf(Button(id = "b_inner", title = "Inner", slot = 1)))
                            )
                        ),
                    ),
                )
            )
        ),
    )

    private suspend fun eventually(timeout: Duration = 5.seconds, condition: () -> Boolean) {
        val deadline = System.nanoTime() + timeout.inWholeNanoseconds
        while (!condition()) {
            assertTrue("Timed out waiting for condition", System.nanoTime() < deadline)
            delay(20.milliseconds)
        }
    }
}

/** Runs [block] on a thread of its own, until closing its socket ends it. */
private fun untilClosed(block: () -> Unit) {
    thread(isDaemon = true) {
        try {
            block()
        } catch (_: IOException) {
        }
    }
}
