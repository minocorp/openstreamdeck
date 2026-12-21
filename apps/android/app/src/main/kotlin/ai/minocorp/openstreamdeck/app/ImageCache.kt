package ai.minocorp.openstreamdeck.app

import android.graphics.BitmapFactory
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Decodes raw PNG/JPEG button images off the main thread and caches each `ImageBitmap` by image ID
 * for the duration of a connection.
 */
@Composable
fun rememberDecodedImages(rawImages: Map<String, ByteArray>): Map<String, ImageBitmap> {
    var decoded by remember { mutableStateOf<Map<String, ImageBitmap>>(emptyMap()) }

    LaunchedEffect(rawImages) {
        if (rawImages.isEmpty()) {
            decoded = emptyMap()
            return@LaunchedEffect
        }
        val missing = rawImages.filterKeys { it !in decoded }
        val pruned = decoded.filterKeys { it in rawImages }
        if (missing.isEmpty()) {
            if (pruned.size != decoded.size) decoded = pruned
            return@LaunchedEffect
        }
        val newlyDecoded = withContext(Dispatchers.Default) {
            buildMap {
                for ((id, bytes) in missing) {
                    val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    if (bitmap != null) {
                        put(id, bitmap.asImageBitmap())
                    }
                }
            }
        }
        decoded = pruned + newlyDecoded
    }

    return decoded
}
