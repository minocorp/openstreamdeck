package ai.minocorp.openstreamdeck.kit

import deck.v1.ShowProfile
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/**
 * Persists the last received [ShowProfile] snapshot per computer so the deck renders immediately
 * on launch, resume, and reconnect instead of flashing an empty grid.
 */
interface DeckSnapshotStore {
    suspend fun load(computerId: String): ShowProfile?
    suspend fun save(snapshot: ShowProfile, computerId: String)
    suspend fun remove(computerId: String)
    suspend fun retain(only: Set<String>)

    companion object {
        val None: DeckSnapshotStore = object : DeckSnapshotStore {
            override suspend fun load(computerId: String): ShowProfile? = null
            override suspend fun save(snapshot: ShowProfile, computerId: String) = Unit
            override suspend fun remove(computerId: String) = Unit
            override suspend fun retain(only: Set<String>) = Unit
        }
    }
}

/** Disk-backed [DeckSnapshotStore] writing Wire-encoded protobuf files atomically. */
class FileDeckCache(
    private val directory: File,
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO,
) : DeckSnapshotStore {

    override suspend fun load(computerId: String): ShowProfile? = withContext(ioDispatcher) {
        val file = fileFor(computerId) ?: return@withContext null
        if (!file.isFile) return@withContext null
        runCatching { ShowProfile.ADAPTER.decode(file.readBytes()) }.getOrNull()
    }

    override suspend fun save(snapshot: ShowProfile, computerId: String) = withContext(ioDispatcher) {
        val target = fileFor(computerId) ?: return@withContext
        try {
            directory.mkdirs()
            val bytes = ShowProfile.ADAPTER.encode(snapshot)
            val tmp = File(directory, "${target.name}.${System.nanoTime()}.tmp")
            try {
                tmp.writeBytes(bytes)
                try {
                    Files.move(
                        tmp.toPath(),
                        target.toPath(),
                        StandardCopyOption.ATOMIC_MOVE,
                        StandardCopyOption.REPLACE_EXISTING,
                    )
                } catch (_: AtomicMoveNotSupportedException) {
                    Files.move(
                        tmp.toPath(),
                        target.toPath(),
                        StandardCopyOption.REPLACE_EXISTING,
                    )
                }
            } finally {
                if (tmp.exists()) tmp.delete()
            }
        } catch (_: Throwable) {
            // Best-effort cache write.
        }
    }

    override suspend fun remove(computerId: String) = withContext(ioDispatcher) {
        val file = fileFor(computerId) ?: return@withContext
        try {
            file.delete()
        } catch (_: Throwable) {
            // Best-effort cache removal.
        }
    }

    override suspend fun retain(only: Set<String>) = withContext(ioDispatcher) {
        val allowed = only.mapNotNull { sanitizeId(it)?.let { id -> "$id.bin" } }.toSet()
        val files = directory.listFiles() ?: return@withContext
        for (file in files) {
            if (file.isFile && file.name !in allowed) {
                try {
                    file.delete()
                } catch (_: Throwable) {
                    // Best-effort cleanup.
                }
            }
        }
    }

    private fun fileFor(computerId: String): File? {
        val sanitized = sanitizeId(computerId) ?: return null
        return File(directory, "$sanitized.bin")
    }

    private fun sanitizeId(computerId: String): String? {
        val lowered = computerId.lowercase()
        if (lowered.isEmpty() || !lowered.all { it in '0'..'9' || it in 'a'..'f' }) return null
        return lowered
    }
}
