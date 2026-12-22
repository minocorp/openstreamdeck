package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.HostResolver
import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import androidx.annotation.RequiresApi
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.withTimeoutOrNull
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.time.Duration.Companion.seconds

/**
 * Resolves a desktop's current LAN address from its mDNS advertisement (`_openstreamdeck._tcp.`),
 * where the service instance name is the desktop ID.
 */
class NsdHostResolver(context: Context) : HostResolver {
    private val nsdManager = context.applicationContext.getSystemService(Context.NSD_SERVICE) as? NsdManager
    private val legacyResolveActive = AtomicBoolean(false)

    override fun resolve(desktopId: String): Flow<String> = channelFlow {
        val manager = nsdManager ?: return@channelFlow
        withTimeoutOrNull(DISCOVERY_TIMEOUT) {
            val flow = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                resolveApi34(manager, desktopId)
            } else {
                resolveLegacy(manager, desktopId)
            }
            flow.collect { send(it) }
        }
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun resolveApi34(manager: NsdManager, desktopId: String): Flow<String> = callbackFlow {
        // NsdManager dispatches onServiceInfoCallbackUnregistered asynchronously after unregistering,
        // so using a direct executor avoids RejectedExecutionException on fast connection wins.
        val directExecutor = Executor { command -> command.run() }
        val query = NsdServiceInfo().apply {
            serviceName = desktopId
            serviceType = SERVICE_TYPE
        }
        val callback = object : NsdManager.ServiceInfoCallback {
            override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {
                close()
            }

            override fun onServiceUpdated(serviceInfo: NsdServiceInfo) {
                val sorted = serviceInfo.hostAddresses
                    .filter { it.isUsable() }
                    .sortedByDescending { it is Inet4Address }
                for (address in sorted) {
                    address.hostAddress?.let { trySend(it) }
                }
            }

            override fun onServiceLost() = Unit

            override fun onServiceInfoCallbackUnregistered() = Unit
        }

        try {
            manager.registerServiceInfoCallback(query, directExecutor, callback)
        } catch (_: Throwable) {
            close()
        }

        awaitClose {
            try {
                manager.unregisterServiceInfoCallback(callback)
            } catch (_: Throwable) {
                // Ignore if already unregistered.
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun resolveLegacy(manager: NsdManager, desktopId: String): Flow<String> = callbackFlow {
        val discoveryListener = object : NsdManager.DiscoveryListener {
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                close()
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onDiscoveryStarted(serviceType: String) = Unit
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit

            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                if (serviceInfo.serviceName != desktopId) return
                // API < 34 allows only one active resolveService call at a time; hold the gate
                // until the async ResolveListener finishes (or synchronous invocation fails).
                if (!legacyResolveActive.compareAndSet(false, true)) return
                val resolveListener = object : NsdManager.ResolveListener {
                    override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) {
                        legacyResolveActive.set(false)
                    }

                    override fun onServiceResolved(info: NsdServiceInfo) {
                        legacyResolveActive.set(false)
                        val host = info.host ?: return
                        if (host.isUsable()) {
                            host.hostAddress?.let { trySend(it) }
                        }
                    }
                }
                try {
                    manager.resolveService(serviceInfo, resolveListener)
                } catch (_: Throwable) {
                    legacyResolveActive.set(false)
                }
            }
        }

        try {
            manager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener)
        } catch (_: Throwable) {
            close()
        }

        awaitClose {
            try {
                manager.stopServiceDiscovery(discoveryListener)
            } catch (_: Throwable) {
                // Ignore if discovery already stopped.
            }
        }
    }

    private fun InetAddress.isUsable(): Boolean =
        !isLoopbackAddress && !isLinkLocalAddress && !isAnyLocalAddress

    companion object {
        private const val SERVICE_TYPE = "_openstreamdeck._tcp."
        private val DISCOVERY_TIMEOUT = 3.seconds
    }
}
