package ai.minocorp.openstreamdeck.app

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assume.assumeNotNull
import org.junit.Rule
import org.junit.rules.ExternalResource
import org.junit.Test
import org.junit.runner.RunWith
import java.net.URI

/**
 * End-to-end UI flow against a running desktop server.
 * Pass `-e OPENSTREAMDECK_EDITOR=<editor-url>` via `adb shell am instrument` or Gradle runner args.
 */
@RunWith(AndroidJUnit4::class)
class DeckFlowTest {

    // The app does not connect without it, and Android 17 only asks a person.
    @get:Rule(order = 0)
    val localNetwork = object : ExternalResource() {
        override fun before() {
            if (Build.VERSION.SDK_INT < 37) return
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            instrumentation.uiAutomation.grantRuntimePermission(
                instrumentation.targetContext.packageName,
                Manifest.permission.ACCESS_LOCAL_NETWORK,
            )
        }
    }

    @get:Rule(order = 1)
    val composeRule = createAndroidComposeRule<MainActivity>()

    @Test
    fun pairPressNavigateFollowEditsAndRevoke() {
        val editorUrl = InstrumentationRegistry.getArguments().getString("OPENSTREAMDECK_EDITOR")
        assumeNotNull("Pass instrumentation arg OPENSTREAMDECK_EDITOR to run DeckFlowTest", editorUrl)
        val editor = requireNotNull(E2eEditorClient.parse(editorUrl!!))

        editor.load(title = "Quick", defaultProfile = "p_main")
        val pairUrl = editor.pairingUrl()

        composeRule.activityRule.scenario.onActivity { activity ->
            activity.startActivity(
                Intent(Intent.ACTION_VIEW, Uri.parse(pairUrl))
                    .setClass(activity, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            )
        }

        // The deck shows while the pairing screen is still fading out over it, taking its taps.
        composeRule.waitUntil(15_000) {
            composeRule.onAllNodesWithText("Quick").fetchSemanticsNodes().isNotEmpty() &&
                composeRule.onAllNodesWithText("Add Computer").fetchSemanticsNodes().isEmpty()
        }

        composeRule.onNodeWithText("Fail").performClick()
        composeRule.waitUntil(10_000) {
            composeRule.onAllNodesWithText("broken").fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithText("Tools").performClick()
        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Inner").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("Back").performClick()
        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Quick").fetchSemanticsNodes().isNotEmpty()
        }

        editor.load(title = "Renamed", defaultProfile = "p_main")
        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Renamed").fetchSemanticsNodes().isNotEmpty()
        }

        editor.load(title = "Renamed", defaultProfile = "p_other")
        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Lonely").fetchSemanticsNodes().isNotEmpty()
        }

        editor.revokeNewestDevice()
        composeRule.waitUntil(10_000) {
            composeRule.onAllNodesWithText("Not Paired").fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithContentDescription("Menu").performClick()
        composeRule.onNodeWithText("Settings").performClick()
        val desktopName = editor.desktopName()
        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText(desktopName).fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText(desktopName).performClick()
        composeRule.onNodeWithText("Remove This Computer").performClick()
        composeRule.onNodeWithText("Remove").performClick()
        composeRule.onNodeWithText("Done").performClick()
        composeRule.onNodeWithText("No Computers").assertIsDisplayed()
    }
}

private class E2eEditorClient(private val base: String, private val key: String) {
    private val http = OkHttpClient()

    fun desktopName(): String {
        val json = request("GET", "api/state")
        return requireNotNull(Regex("\"desktop_name\"\\s*:\\s*\"([^\"]+)\"").find(json)?.groupValues?.get(1))
    }

    fun load(title: String, defaultProfile: String) {
        val stateJson = request("GET", "api/state")
        val portField = Regex("\"port\"\\s*:\\s*(\\d+)").find(stateJson)?.groupValues?.get(1)?.let { "\"port\": $it," } ?: ""
        val config = """
            {"version": 1, $portField "default_profile_id": "$defaultProfile", "profiles": [
              {"id": "p_main", "name": "Main", "pages": [{"buttons": [
                {"id": "b_quick", "slot": 0, "title": "$title", "icon": {"type": "builtin", "name": "rocket"}, "action": {"type": "shell", "command": "true"}},
                {"id": "b_slow", "slot": 1, "title": "Slow", "background_color": "#1E6EF4", "action": {"type": "shell", "command": "sleep 2"}},
                {"id": "b_fail", "slot": 2, "title": "Fail", "background_color": "#E9152D", "action": {"type": "shell", "command": "echo broken >&2; exit 3"}},
                {"id": "b_tools", "slot": 3, "title": "Tools", "icon": {"type": "builtin", "name": "wrench"}, "folder": {"pages": [{"buttons": [
                  {"id": "b_inner", "slot": 1, "title": "Inner", "action": {"type": "shell", "command": "true"}}
                ]}]}}
              ]}]},
              {"id": "p_other", "name": "Other", "pages": [{"buttons": [
                {"id": "b_lonely", "slot": 0, "title": "Lonely", "action": {"type": "shell", "command": "true"}}
              ]}]}
            ]}
        """.trimIndent()
        val revision = requireNotNull(Regex("\"revision\"\\s*:\\s*(\\d+)").find(stateJson)?.groupValues?.get(1))
        request("PUT", "api/config", config, ifMatch = "\"$revision\"")
    }

    fun pairingUrl(): String {
        val json = request("POST", "api/pairing")
        val raw = requireNotNull(Regex("\"url\"\\s*:\\s*\"([^\"]+)\"").find(json)?.groupValues?.get(1))
        return raw.replace(Regex("host=[^&]+"), "host=127.0.0.1")
    }

    fun revokeNewestDevice() {
        val json = request("GET", "api/devices")
        val regex = Regex("\\{[^}]*\"id\"\\s*:\\s*\"([^\"]+)\"[^}]*\"paired_at\"\\s*:\\s*([0-9.]+)[^}]*\\}")
        val newest = regex.findAll(json).maxByOrNull { it.groupValues[2].toDouble() } ?: return
        request("DELETE", "api/devices/${newest.groupValues[1]}")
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
        fun parse(raw: String): E2eEditorClient? {
            val uri = URI(raw)
            val key = uri.fragment?.split('&')?.firstOrNull { it.startsWith("key=") }?.removePrefix("key=")
                ?: return null
            val scheme = uri.scheme ?: return null
            val host = uri.host ?: return null
            val port = uri.port.takeIf { it > 0 } ?: return null
            return E2eEditorClient("$scheme://$host:$port", key)
        }
    }
}
