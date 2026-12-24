package ai.minocorp.openstreamdeck.kit

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeNotNull
import org.junit.Test
import java.net.URI
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/**
 * Live integration tests against a running desktop server.
 * Enabled when `OPENSTREAMDECK_EDITOR` points to the desktop's editor link.
 */
class LiveDesktopTest {

    @Test
    fun pairsPressesFollowsEditsAndHonorsRevocation() = runBlocking {
        val editor = EditorClient.fromEnvironment()
        assumeNotNull("Set OPENSTREAMDECK_EDITOR to run live desktop tests", editor)
        editor!!

        editor.loadFixture(title = "Quick")
        val link = requireNotNull(PairingLink.parse(editor.pairingUrl()))
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val session = DeckSession(
            computer = loopbackComputer(link),
            credential = DeckSession.Credential.PairingCode(link.code),
            deviceName = "AndroidDeckKitTests",
            scope = scope,
        )
        try {
            session.start()
            eventually { session.snapshot.value.state == DeckSession.State.Connected && session.snapshot.value.profile != null }
            val buttons = requireNotNull(session.snapshot.value.levels.firstOrNull()?.pages?.firstOrNull()?.buttons)
            assertEquals(listOf("Quick", "Slow", "Fail", "Tools"), buttons.map { it.title })
            assertEquals(DeckSession.Grid.Standard, session.snapshot.value.grid)
            assertNotNull(session.snapshot.value.images[buttons[0].image_id])
            assertEquals(0xE9152D, buttons[2].background_color)

            session.press("b_fail")
            eventually { session.snapshot.value.statuses["b_fail"] == DeckSession.PressStatus.Failed(DeckSession.PressFailure.Reported("broken")) }

            session.press("b_slow")
            eventually { session.snapshot.value.statuses["b_slow"] == DeckSession.PressStatus.Running }
            eventually { session.snapshot.value.statuses["b_slow"] == DeckSession.PressStatus.Succeeded }

            session.press("b_quick")
            delay(500)
            assertNull(session.snapshot.value.statuses["b_quick"])

            session.openFolder("b_tools")
            assertEquals(listOf("p_main", "b_tools"), session.snapshot.value.levels.map { it.id })
            editor.loadFixture(title = "Renamed")
            eventually { session.snapshot.value.profile?.pages?.firstOrNull()?.buttons?.firstOrNull()?.title == "Renamed" }
            assertEquals(listOf("b_tools"), session.snapshot.value.folderPath)
            session.closeFolder()
            assertEquals(1, session.snapshot.value.levels.size)

            editor.revoke(deviceNamed = "AndroidDeckKitTests")
            eventually { session.snapshot.value.state == DeckSession.State.Failed(DeckSession.Failure.TokenInvalid) }
        } finally {
            session.stop()
            scope.cancel()
        }
    }

    @Test
    fun refusesUsedPairingCode() = runBlocking {
        val editor = EditorClient.fromEnvironment()
        assumeNotNull("Set OPENSTREAMDECK_EDITOR to run live desktop tests", editor)
        editor!!

        val link = requireNotNull(PairingLink.parse(editor.pairingUrl()))
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val first = DeckSession(loopbackComputer(link), DeckSession.Credential.PairingCode(link.code), "AndroidDeckKitTests", scope)
        val second = DeckSession(loopbackComputer(link), DeckSession.Credential.PairingCode(link.code), "AndroidDeckKitTests", scope)
        try {
            first.start()
            eventually { first.snapshot.value.state == DeckSession.State.Connected }

            second.start()
            eventually { second.snapshot.value.state == DeckSession.State.Failed(DeckSession.Failure.PairingCodeInvalid) }
            editor.revoke(deviceNamed = "AndroidDeckKitTests")
        } finally {
            first.stop()
            second.stop()
            scope.cancel()
        }
    }

    @Test
    fun reportsUnreachableComputer() = runBlocking {
        val editor = EditorClient.fromEnvironment()
        assumeNotNull("Set OPENSTREAMDECK_EDITOR to run live desktop tests", editor)

        val raw = "openstreamdeck://pair?id=${"0".repeat(32)}&host=127.0.0.1&port=9&fp=${"0".repeat(64)}&code=${"0".repeat(32)}"
        val link = requireNotNull(PairingLink.parse(raw))
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val session = DeckSession(loopbackComputer(link), DeckSession.Credential.PairingCode(link.code), "AndroidDeckKitTests", scope)
        try {
            session.start()
            eventually(8.seconds) { session.snapshot.value.state == DeckSession.State.Failed(DeckSession.Failure.Unreachable) }
        } finally {
            session.stop()
            scope.cancel()
        }
    }

    private fun loopbackComputer(link: PairingLink): Computer =
        Computer(id = link.desktopId, name = "", hosts = listOf("127.0.0.1"), port = link.port, fingerprint = link.fingerprint)

    private suspend fun eventually(timeout: Duration = 10.seconds, condition: () -> Boolean) {
        val deadline = System.nanoTime() + timeout.inWholeNanoseconds
        while (!condition()) {
            assertTrue("Timed out waiting for live desktop condition", System.nanoTime() < deadline)
            delay(20.milliseconds)
        }
    }
}

private class EditorClient(private val base: String, private val key: String) {
    private val http = OkHttpClient()

    fun loadFixture(title: String) {
        val stateJson = request("GET", "api/state")
        val portMatch = Regex("\"port\"\\s*:\\s*(\\d+)").find(stateJson)
        val portField = portMatch?.groupValues?.get(1)?.let { "\"port\": $it," } ?: ""
        val config = """
            {"version": 1, $portField "default_profile_id": "p_main", "profiles": [{"id": "p_main", "name": "Main", "pages": [{"buttons": [
              {"id": "b_quick", "slot": 0, "title": "$title", "icon": {"type": "builtin", "name": "rocket"}, "action": {"type": "shell", "command": "true"}},
              {"id": "b_slow", "slot": 1, "title": "Slow", "background_color": "#1E6EF4", "action": {"type": "shell", "command": "sleep 1"}},
              {"id": "b_fail", "slot": 2, "title": "Fail", "background_color": "#E9152D", "action": {"type": "shell", "command": "echo broken >&2; exit 3"}},
              {"id": "b_tools", "slot": 3, "title": "Tools", "icon": {"type": "builtin", "name": "wrench"}, "folder": {"pages": [{"buttons": [
                {"id": "b_inner", "slot": 1, "title": "Inner", "action": {"type": "shell", "command": "true"}}
              ]}]}}
            ]}]}]}
        """.trimIndent()
        val revision = requireNotNull(Regex("\"revision\"\\s*:\\s*(\\d+)").find(stateJson)?.groupValues?.get(1))
        request("PUT", "api/config", config, ifMatch = "\"$revision\"")
    }

    fun pairingUrl(): String {
        val json = request("POST", "api/pairing")
        return requireNotNull(Regex("\"url\"\\s*:\\s*\"([^\"]+)\"").find(json)?.groupValues?.get(1))
    }

    fun revoke(deviceNamed: String) {
        val json = request("GET", "api/devices")
        val regex = Regex("\\{[^}]*\"id\"\\s*:\\s*\"([^\"]+)\"[^}]*\"name\"\\s*:\\s*\"([^\"]+)\"[^}]*\\}")
        for (match in regex.findAll(json)) {
            if (match.groupValues[2] == deviceNamed) {
                request("DELETE", "api/devices/${match.groupValues[1]}")
            }
        }
    }

    private fun request(method: String, path: String, body: String? = null, ifMatch: String? = null): String {
        val reqBody = body?.toRequestBody("application/json".toMediaType())
            ?: if (method == "POST") ByteArray(0).toRequestBody(null) else null
        val req = Request.Builder()
            .url("$base/$path")
            .header("x-editor-key", key)
            .apply { if (ifMatch != null) header("If-Match", ifMatch) }
            .method(method, reqBody)
            .build()
        http.newCall(req).execute().use { response ->
            val text = response.body.string()
            require(response.isSuccessful) { "$method $path answered ${response.code}: $text" }
            return text
        }
    }

    companion object {
        fun fromEnvironment(): EditorClient? {
            val raw = System.getenv("OPENSTREAMDECK_EDITOR") ?: return null
            val uri = URI(raw)
            val key = uri.fragment?.split('&')?.firstOrNull { it.startsWith("key=") }?.removePrefix("key=")
                ?: return null
            val scheme = uri.scheme ?: return null
            val host = uri.host ?: return null
            val port = uri.port.takeIf { it > 0 } ?: return null
            return EditorClient("$scheme://$host:$port", key)
        }
    }
}
