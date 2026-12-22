package ai.minocorp.openstreamdeck.kit

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow

/**
 * Snapshot of network reachability. Distinct [Satisfied.networkKey] values signal interface or
 * route changes (e.g. Wi-Fi switch or VPN toggle) so reconnection backoff wakes immediately.
 */
sealed interface NetworkAvailability {
    val isSatisfied: Boolean

    data class Satisfied(val networkKey: String = "default") : NetworkAvailability {
        override val isSatisfied: Boolean = true
    }

    data object Unsatisfied : NetworkAvailability {
        override val isSatisfied: Boolean = false
    }
}

/** Observes device network availability changes. */
fun interface NetworkMonitor {
    fun updates(): Flow<NetworkAvailability>

    companion object {
        val AlwaysOnline: NetworkMonitor = NetworkMonitor { emptyFlow() }
    }
}
