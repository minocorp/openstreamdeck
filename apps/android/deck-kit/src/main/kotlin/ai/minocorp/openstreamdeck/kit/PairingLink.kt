package ai.minocorp.openstreamdeck.kit

import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/** Parsed `openstreamdeck://pair` link shown as a QR code on the desktop. */
class PairingLink(
    val desktopId: String,
    val hosts: List<String>,
    val port: Int,
    fingerprint: ByteArray,
    val code: String,
) {
    val fingerprint: ByteArray = fingerprint.copyOf()

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is PairingLink) return false
        return desktopId == other.desktopId &&
            hosts == other.hosts &&
            port == other.port &&
            fingerprint.contentEquals(other.fingerprint) &&
            code == other.code
    }

    override fun hashCode(): Int {
        var result = desktopId.hashCode()
        result = 31 * result + hosts.hashCode()
        result = 31 * result + port
        result = 31 * result + fingerprint.contentHashCode()
        result = 31 * result + code.hashCode()
        return result
    }

    override fun toString(): String =
        "PairingLink(desktopId=$desktopId, hosts=$hosts, port=$port)"

    companion object {
        fun parse(raw: String): PairingLink? {
            val uri = try {
                URI(raw.trim())
            } catch (_: Exception) {
                return null
            }
            if (uri.scheme != "openstreamdeck" || uri.host != "pair") return null
            val rawQuery = uri.rawQuery ?: return null
            val query = parseQuery(rawQuery)

            val id = query["id"]?.let { hex(it, bytes = 16) } ?: return null
            val hosts = query["host"]
                ?.split(',')
                ?.map { it.trim() }
                ?.filter { it.isNotEmpty() }
                ?.takeIf { it.isNotEmpty() }
                ?: return null
            val port = query["port"]?.toIntOrNull()?.takeIf { it in 1..65535 } ?: return null
            val fpHex = query["fp"]?.let { hex(it, bytes = 32) } ?: return null
            val code = query["code"]?.let { hex(it, bytes = 16) } ?: return null

            return PairingLink(
                desktopId = id,
                hosts = hosts,
                port = port,
                fingerprint = decodeHex(fpHex),
                code = code,
            )
        }

        private fun parseQuery(rawQuery: String): Map<String, String> {
            val map = LinkedHashMap<String, String>()
            for (part in rawQuery.split('&')) {
                if (part.isEmpty()) continue
                val eq = part.indexOf('=')
                if (eq <= 0) continue
                val key = decodeQueryComponent(part.substring(0, eq))
                val value = decodeQueryComponent(part.substring(eq + 1))
                map.putIfAbsent(key, value)
            }
            return map
        }

        private fun decodeQueryComponent(value: String): String =
            URLDecoder.decode(value.replace("+", "%2B"), StandardCharsets.UTF_8)

        private fun hex(value: String, bytes: Int): String? {
            val lowered = value.lowercase()
            if (lowered.length != bytes * 2) return null
            if (!lowered.all { it in '0'..'9' || it in 'a'..'f' }) return null
            return lowered
        }

        internal fun decodeHex(hex: String): ByteArray = ByteArray(hex.length / 2) { index ->
            hex.substring(index * 2, index * 2 + 2).toInt(16).toByte()
        }

        internal fun encodeHex(bytes: ByteArray): String = buildString(bytes.size * 2) {
            for (byte in bytes) {
                val v = byte.toInt() and 0xFF
                append("0123456789abcdef"[v ushr 4])
                append("0123456789abcdef"[v and 0x0F])
            }
        }
    }
}
