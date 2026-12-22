package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.NetworkAvailability
import ai.minocorp.openstreamdeck.kit.NetworkMonitor
import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged

/**
 * Observes default network connectivity and route/interface changes via [ConnectivityManager].
 * Any switch between Wi-Fi networks or VPNs emits a distinct [NetworkAvailability.Satisfied] key
 * so [ai.minocorp.openstreamdeck.kit.DeckSession] wakes reconnect backoff immediately.
 */
class AndroidNetworkMonitor(context: Context) : NetworkMonitor {
    private val connectivityManager =
        context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager

    override fun updates(): Flow<NetworkAvailability> = callbackFlow {
        val manager = connectivityManager
        if (manager == null) {
            trySend(NetworkAvailability.Satisfied("unknown"))
            close()
            return@callbackFlow
        }

        fun currentAvailability(): NetworkAvailability {
            val active = manager.activeNetwork ?: return NetworkAvailability.Unsatisfied
            val caps = manager.getNetworkCapabilities(active) ?: return NetworkAvailability.Unsatisfied
            return availabilityFor(active, caps, manager.getLinkProperties(active))
        }

        trySend(currentAvailability())

        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                trySend(currentAvailability())
            }

            override fun onLost(network: Network) {
                // On some API levels activeNetwork still briefly points to the just-lost network.
                if (manager.activeNetwork == network) {
                    trySend(NetworkAvailability.Unsatisfied)
                } else {
                    trySend(currentAvailability())
                }
            }

            override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
                trySend(availabilityFor(network, networkCapabilities, manager.getLinkProperties(network)))
            }

            override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
                val caps = manager.getNetworkCapabilities(network)
                if (caps != null) {
                    trySend(availabilityFor(network, caps, linkProperties))
                } else {
                    trySend(currentAvailability())
                }
            }
        }

        val registered = runCatching {
            manager.registerDefaultNetworkCallback(callback)
            true
        }.getOrDefault(false)

        if (!registered) {
            trySend(NetworkAvailability.Satisfied("fallback"))
            close()
            return@callbackFlow
        }

        awaitClose {
            try {
                manager.unregisterNetworkCallback(callback)
            } catch (_: Throwable) {
                // Ignore if already unregistered.
            }
        }
    }.conflate().distinctUntilChanged()

    private fun availabilityFor(
        network: Network,
        capabilities: NetworkCapabilities,
        linkProperties: LinkProperties?,
    ): NetworkAvailability {
        val hasUsb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_USB)
        val hasTransport = capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ||
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
            hasUsb
        if (!hasTransport) return NetworkAvailability.Unsatisfied

        val iface = linkProperties?.interfaceName.orEmpty()
        val transports = buildString {
            if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) append('w')
            if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) append('e')
            if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) append('v')
            if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) append('c')
            if (hasUsb) append('u')
        }
        return NetworkAvailability.Satisfied("${network.networkHandle}:$transports:$iface")
    }
}
