package ai.minocorp.openstreamdeck.kit

import deck.v1.DesktopMessage
import deck.v1.PhoneMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

internal sealed class ConnectionError(message: String, cause: Throwable? = null) : Exception(message, cause) {
    class Unreachable(cause: Throwable? = null) : ConnectionError("Desktop unreachable", cause)
    class UnexpectedMessage(cause: Throwable? = null) : ConnectionError("Unexpected WebSocket message", cause)
    class Closed : ConnectionError("Connection closed")
}

internal interface DeckTransport {
    suspend fun send(message: PhoneMessage)
    suspend fun receive(): DesktopMessage
    fun close()
}

/**
 * A WebSocket to a desktop, pinned to the SHA-256 of its DER-encoded leaf certificate.
 *
 * The desktop's self-signed certificate uses `openstreamdeck.local` as its SAN regardless of the
 * IP address (LAN or Tailscale), so authentication is strictly the pinned leaf certificate
 * fingerprint rather than CA chain or hostname verification.
 */
internal class DeckConnection private constructor(
    private val webSocket: WebSocket,
    private val incoming: Channel<DesktopMessage>,
) : DeckTransport {
    override suspend fun send(message: PhoneMessage) {
        val bytes = PhoneMessage.ADAPTER.encodeByteString(message)
        if (!webSocket.send(bytes)) {
            throw ConnectionError.Closed()
        }
    }

    override suspend fun receive(): DesktopMessage = incoming.receive()

    override fun close() {
        webSocket.cancel()
        incoming.close()
    }

    companion object {
        const val SUBPROTOCOL = "deck.v2"
        private val HANDSHAKE_TIMEOUT: Duration = 5.seconds
        // A ping still unanswered when the next one is due ends the connection, so a dead one is noticed within
        // two intervals, while a press may run for as long as its command does.
        private const val PING_INTERVAL_SECONDS = 3L

        val defaultClient: OkHttpClient by lazy { OkHttpClient() }

        suspend fun open(
            computer: Computer,
            hostResolver: HostResolver = HostResolver.None,
            baseClient: OkHttpClient = defaultClient,
            pingIntervalSeconds: Long = PING_INTERVAL_SECONDS,
        ): DeckConnection = coroutineScope {
            val client = pinnedClient(computer.fingerprint, baseClient, pingIntervalSeconds)
            val outcomes = Channel<Result<DeckConnection>>(
                capacity = Channel.UNLIMITED,
                onUndeliveredElement = { result -> result.getOrNull()?.close() },
            )
            val tried = ConcurrentHashMap.newKeySet<String>()
            val jobs = CopyOnWriteArrayList<Job>()
            val pending = AtomicInteger(0)
            val resolverDone = AtomicBoolean(false)
            val raceEnded = AtomicBoolean(false)

            fun maybeCloseOutcomes() {
                if (resolverDone.get() && pending.get() == 0) {
                    outcomes.close()
                }
            }

            fun tryHost(rawHost: String) {
                val host = rawHost.trim()
                if (host.isEmpty() || raceEnded.get() || !tried.add(host)) return
                pending.incrementAndGet()
                val job = launch {
                    val result = try {
                        Result.success(handshake(host, computer.port, client))
                    } catch (cancel: CancellationException) {
                        throw cancel
                    } catch (error: Throwable) {
                        Result.failure(error)
                    }
                    if (raceEnded.get() || !outcomes.trySend(result).isSuccess) {
                        result.getOrNull()?.close()
                    }
                    if (pending.decrementAndGet() == 0) {
                        maybeCloseOutcomes()
                    }
                }
                jobs += job
                if (raceEnded.get()) {
                    job.cancel()
                }
            }

            for (host in computer.addresses) {
                tryHost(host)
            }

            val resolverJob = launch {
                try {
                    hostResolver.resolve(computer.id).collect { host ->
                        tryHost(host)
                    }
                } catch (cancel: CancellationException) {
                    throw cancel
                } catch (_: Throwable) {
                    // Discovery errors are non-fatal; saved hosts continue racing.
                } finally {
                    resolverDone.set(true)
                    maybeCloseOutcomes()
                }
            }

            var failure: Throwable = ConnectionError.Unreachable()
            var winner: DeckConnection? = null
            try {
                for (result in outcomes) {
                    val connection = result.getOrNull()
                    if (connection != null) {
                        winner = connection
                        break
                    }
                    val error = result.exceptionOrNull()
                    if (error is DeckSession.Failure) {
                        // A protocol-level failure came from the certificate-pinned desktop itself,
                        // so waiting for slower candidate hosts cannot produce a valid connection.
                        failure = error
                        break
                    }
                }
            } finally {
                raceEnded.set(true)
                resolverJob.cancel()
                jobs.forEach { it.cancel() }
                outcomes.close()
                // Close any extra connections already buffered in the channel.
                while (true) {
                    val extra = outcomes.tryReceive().getOrNull()?.getOrNull() ?: break
                    extra.close()
                }
            }

            winner ?: throw failure
        }

        private suspend fun handshake(
            host: String,
            port: Int,
            client: OkHttpClient,
        ): DeckConnection = withTimeoutOrNull(HANDSHAKE_TIMEOUT) {
            val formattedHost = if (':' in host && !host.startsWith('[')) "[$host]" else host
            val request = Request.Builder()
                .url("wss://$formattedHost:$port/")
                .header("Sec-WebSocket-Protocol", SUBPROTOCOL)
                .build()

            suspendCancellableCoroutine { continuation ->
                val incoming = Channel<DesktopMessage>(Channel.UNLIMITED)
                val opened = AtomicBoolean(false)

                val listener = object : WebSocketListener() {
                    override fun onOpen(webSocket: WebSocket, response: Response) {
                        val selected = response.header("Sec-WebSocket-Protocol")
                        if (selected != SUBPROTOCOL) {
                            webSocket.close(1000, null)
                            incoming.close()
                            if (opened.compareAndSet(false, true) && continuation.isActive) {
                                continuation.resumeWithException(DeckSession.Failure.Incompatible)
                            }
                            return
                        }
                        if (opened.compareAndSet(false, true)) {
                            val connection = DeckConnection(webSocket, incoming)
                            continuation.resume(connection) { _, unused, _ -> unused.close() }
                        } else {
                            webSocket.cancel()
                            incoming.close()
                        }
                    }

                    override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                        try {
                            val message = DesktopMessage.ADAPTER.decode(bytes)
                            incoming.trySend(message)
                        } catch (error: Throwable) {
                            incoming.close(ConnectionError.UnexpectedMessage(error))
                            webSocket.cancel()
                        }
                    }

                    override fun onMessage(webSocket: WebSocket, text: String) {
                        incoming.close(ConnectionError.UnexpectedMessage())
                        webSocket.cancel()
                    }

                    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                        webSocket.close(1000, null)
                        incoming.close()
                    }

                    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                        incoming.close()
                    }

                    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                        if (opened.compareAndSet(false, true)) {
                            incoming.close()
                            if (continuation.isActive) {
                                continuation.resumeWithException(ConnectionError.Unreachable(t))
                            }
                        } else {
                            incoming.close(t)
                        }
                    }
                }

                val webSocket = client.newWebSocket(request, listener)
                continuation.invokeOnCancellation {
                    webSocket.cancel()
                    incoming.close()
                }
            }
        } ?: throw ConnectionError.Unreachable()

        private fun pinnedClient(
            fingerprint: ByteArray,
            baseClient: OkHttpClient,
            pingIntervalSeconds: Long,
        ): OkHttpClient {
            val expected = fingerprint.copyOf()
            val trustManager = object : X509TrustManager {
                override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                    throw CertificateException("Client certificates are not supported")
                }

                override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                    val leaf = chain?.firstOrNull()
                        ?: throw CertificateException("Empty server certificate chain")
                    val actual = MessageDigest.getInstance("SHA-256").digest(leaf.encoded)
                    if (!actual.contentEquals(expected)) {
                        throw CertificateException("Server certificate fingerprint mismatch")
                    }
                }

                override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
            }

            val sslContext = SSLContext.getInstance("TLS").apply {
                init(null, arrayOf(trustManager), SecureRandom())
            }

            return baseClient.newBuilder()
                .sslSocketFactory(sslContext.socketFactory, trustManager)
                .hostnameVerifier { _, _ -> true }
                .protocols(listOf(Protocol.HTTP_1_1))
                .connectTimeout(HANDSHAKE_TIMEOUT.inWholeMilliseconds, TimeUnit.MILLISECONDS)
                .pingInterval(pingIntervalSeconds, TimeUnit.SECONDS)
                .build()
        }
    }
}
