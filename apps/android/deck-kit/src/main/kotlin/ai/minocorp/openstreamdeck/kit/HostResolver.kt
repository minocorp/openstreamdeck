package ai.minocorp.openstreamdeck.kit

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow

/**
 * Resolves live LAN host addresses for a desktop ID (e.g., via Android's NsdManager for
 * `_openstreamdeck._tcp.`). Emitted addresses are raced in parallel alongside `Computer.hosts`.
 */
fun interface HostResolver {
    fun resolve(desktopId: String): Flow<String>

    companion object {
        val None: HostResolver = HostResolver { emptyFlow() }
    }
}
