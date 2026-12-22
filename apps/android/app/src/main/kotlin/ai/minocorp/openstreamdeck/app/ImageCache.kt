package ai.minocorp.openstreamdeck.app

import android.graphics.BitmapFactory
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import okio.ByteString

/** Decodes raw PNG/JPEG button artwork bytes into a Compose [ImageBitmap]. */
fun interface ImageDecoder {
    fun decode(bytes: ByteString): ImageBitmap?

    companion object {
        val Android: ImageDecoder = ImageDecoder { bytes ->
            val raw = bytes.toByteArray()
            BitmapFactory.decodeByteArray(raw, 0, raw.size)?.asImageBitmap()
        }

        val None: ImageDecoder = ImageDecoder { null }
    }
}

/**
 * Reuses already-decoded [ImageBitmap]s across snapshot emissions whenever an image ID maps to
 * the exact same [ByteString], and drops entries no longer referenced by the current snapshot.
 */
internal class DecodedImageCache(
    private val decoder: ImageDecoder,
) {
    private data class Entry(
        val bytes: ByteString,
        val bitmap: ImageBitmap,
    )

    private val entries = HashMap<String, Entry>()
    private var lastRaw: Map<String, ByteString>? = null
    private var lastResult: Map<String, ImageBitmap> = emptyMap()

    /** Returns the cached map synchronously if [rawImages] is unchanged, avoiding a dispatcher hop. */
    @Synchronized
    fun fastMatch(rawImages: Map<String, ByteString>): Map<String, ImageBitmap>? {
        if (rawImages.isEmpty() && lastResult.isEmpty() && entries.isEmpty()) return emptyMap()
        if (rawImages === lastRaw || rawImages == lastRaw) return lastResult
        return null
    }

    @Synchronized
    fun sync(rawImages: Map<String, ByteString>): Map<String, ImageBitmap> {
        if (rawImages.isEmpty()) {
            entries.clear()
            lastRaw = emptyMap()
            lastResult = emptyMap()
            return emptyMap()
        }
        entries.keys.retainAll(rawImages.keys)
        val result = LinkedHashMap<String, ImageBitmap>(rawImages.size)
        for ((id, bytes) in rawImages) {
            val existing = entries[id]
            if (existing != null && existing.bytes == bytes) {
                result[id] = existing.bitmap
            } else {
                val decoded = decoder.decode(bytes)
                if (decoded != null) {
                    entries[id] = Entry(bytes, decoded)
                    result[id] = decoded
                } else {
                    entries.remove(id)
                }
            }
        }
        lastRaw = rawImages
        lastResult = result
        return result
    }
}
