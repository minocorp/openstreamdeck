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
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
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
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.MessageDigest
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

class DeckSessionTest {

    @Test
    fun connectsHandlesProfileFolderPressesAndLiveEdits() = runBlocking {
        val heldCert = HeldCertificate.Builder()
            .commonName("openstreamdeck.local")
            .addSubjectAlternativeName("openstreamdeck.local")
            .build()
        val fingerprint = MessageDigest.getInstance("SHA-256").digest(heldCert.certificate.encoded)
        val server = MockWebServer()
        server.useHttps(HandshakeCertificates.Builder().heldCertificate(heldCert).build().sslSocketFactory())

        val serverScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        val listener = object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                val msg = PhoneMessage.ADAPTER.decode(bytes)
                msg.hello?.let {
                    webSocket.send(
                        DesktopMessage.ADAPTER.encodeByteString(
                            DesktopMessage(welcome = Welcome(desktop_name = "Test Mac", issued_token = "tok_123"))
                        )
                    )
                    webSocket.send(
                        DesktopMessage.ADAPTER.encodeByteString(
                            DesktopMessage(
                                show_profile = ShowProfile(
                                    profile = sampleProfile(title = "Quick"),
                                    images = mapOf("img_1" to byteArrayOf(1, 2, 3).toByteString()),
                                    grid = GridSize(columns = 4, rows = 3),
                                )
                            )
                        )
                    )
                }
                msg.press?.let { press ->
                    when (press.button_id) {
                        "b_quick" -> webSocket.send(
                            DesktopMessage.ADAPTER.encodeByteString(
                                DesktopMessage(press_result = PressResult(press_id = press.press_id, ok = true))
                            )
                        )
                        "b_fail" -> webSocket.send(
                            DesktopMessage.ADAPTER.encodeByteString(
                                DesktopMessage(
                                    press_result = PressResult(
                                        press_id = press.press_id,
                                        ok = false,
                                        error_message = "broken",
                                    )
                                )
                            )
                        )
                        "b_slow" -> {
                            Thread {
                                Thread.sleep(450)
                                webSocket.send(
                                    DesktopMessage.ADAPTER.encodeByteString(
                                        DesktopMessage(press_result = PressResult(press_id = press.press_id, ok = true))
                                    )
                                )
                            }.start()
                        }
                    }
                }
            }
        }
        server.enqueue(
            MockResponse.Builder()
                .addHeader("Sec-WebSocket-Protocol", DeckConnection.SUBPROTOCOL)
                .webSocketUpgrade(listener)
                .build()
        )
        server.start()

        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        var welcomedName: String? = null
        var issuedToken: String? = null
        try {
            val computer = Computer(
                id = "0123456789abcdef0123456789abcdef",
                name = "",
                hosts = listOf("127.0.0.1"),
                port = server.port,
                fingerprint = fingerprint,
            )
            val session = DeckSession(
                computer = computer,
                credential = DeckSession.Credential.PairingCode("ea832aad40dc11c54cd1a24003fd8632"),
                deviceName = "Pixel Test",
                scope = scope,
                onWelcome = {
                    welcomedName = it.desktop_name
                    issuedToken = it.issued_token
                },
            )
            session.start()

            eventually { session.snapshot.value.state == DeckSession.State.Connected && session.snapshot.value.profile != null }
            assertEquals("Test Mac", welcomedName)
            assertEquals("tok_123", issuedToken)
            assertEquals(DeckSession.Grid(4, 3), session.snapshot.value.grid)
            assertNotNull(session.snapshot.value.images["img_1"])

            session.press("b_fail")
            eventually { session.snapshot.value.statuses["b_fail"] == DeckSession.PressStatus.Failed("broken") }

            session.press("b_slow")
            eventually { session.snapshot.value.statuses["b_slow"] == DeckSession.PressStatus.Running }
            eventually { session.snapshot.value.statuses["b_slow"] == DeckSession.PressStatus.Succeeded }

            session.press("b_quick")
            delay(400)
            assertNull(session.snapshot.value.statuses["b_quick"])

            session.openFolder("b_tools")
            assertEquals(listOf("p_main", "b_tools"), session.snapshot.value.levels.map { it.id })
            session.closeFolder()
            assertEquals(listOf("p_main"), session.snapshot.value.levels.map { it.id })

            session.stop()
        } finally {
            scope.cancel()
            serverScope.cancel()
            server.close()
        }
    }

    @Test
    fun detectsIncompatibleSubprotocol() = runBlocking {
        val heldCert = HeldCertificate.Builder()
            .commonName("openstreamdeck.local")
            .addSubjectAlternativeName("openstreamdeck.local")
            .build()
        val fingerprint = MessageDigest.getInstance("SHA-256").digest(heldCert.certificate.encoded)
        val server = MockWebServer()
        server.useHttps(HandshakeCertificates.Builder().heldCertificate(heldCert).build().sslSocketFactory())
        // Server accepts upgrade without Sec-WebSocket-Protocol header and immediately closes,
        // matching apps/desktop/src/phone.rs.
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
                name = "Old Mac",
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
    fun reportsRejectedTokenAndUsesHostResolver() = runBlocking {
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
            // Stored host list is empty; HostResolver supplies 127.0.0.1 dynamically.
            val computer = Computer(
                id = "0123456789abcdef0123456789abcdef",
                name = "Mac",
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
                name = "Mac",
                hosts = listOf("127.0.0.1"),
                port = server.port,
                fingerprint = ByteArray(32), // Wrong fingerprint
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
