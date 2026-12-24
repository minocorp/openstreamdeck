package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.ui.LocalDeckHapticsEnabled
import ai.minocorp.openstreamdeck.ui.LocalDeckReduceMotion
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.os.Bundle
import android.provider.Settings
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle

class MainActivity : ComponentActivity() {
    private val app: OpenStreamDeckApp
        get() = application as OpenStreamDeckApp

    private var immersiveActive: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )
        // A recreated activity, or one reopened from recents, carries a link that was already handled.
        val fromHistory = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if (savedInstanceState == null && !fromHistory) handleIntent(intent)

        val model = app.model
        setContent {
            val uiState by model.uiState.collectAsStateWithLifecycle()
            val snapshot by model.sessionSnapshot.collectAsStateWithLifecycle()

            val showingDeck = uiState.loaded && uiState.current != null && uiState.overlay == AppOverlay.None
            val activeGrid = if (snapshot?.profile != null) snapshot!!.grid else uiState.lastGrid
            val keepScreenOn = uiState.keepAwake && snapshot?.isRecentlyConnected == true

            var reduceMotion by remember { mutableStateOf(readReduceMotion()) }
            LifecycleResumeEffect(Unit) {
                reduceMotion = readReduceMotion()
                onPauseOrDispose {}
            }

            LaunchedEffect(keepScreenOn) {
                if (keepScreenOn) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }

            LaunchedEffect(showingDeck) {
                immersiveActive = showingDeck
                applySystemBarVisibility(immersive = showingDeck)
            }

            LaunchedEffect(showingDeck, activeGrid) {
                if (showingDeck && snapshot?.profile != null) {
                    model.rememberGrid(activeGrid)
                }
                applyOrientationLock(showingDeck = showingDeck, grid = activeGrid)
            }

            OpenStreamDeckTheme {
                CompositionLocalProvider(
                    LocalDeckHapticsEnabled provides uiState.hapticsEnabled,
                    LocalDeckReduceMotion provides reduceMotion,
                ) {
                    RootScreen(model = model)
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        app.model.refreshLocalNetwork()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applySystemBarVisibility(immersive = immersiveActive)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        val data = intent?.dataString ?: return
        app.model.openDeepLink(data)
    }

    private fun readReduceMotion(): Boolean = runCatching {
        Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }.getOrDefault(false)

    private fun applySystemBarVisibility(immersive: Boolean) {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (immersive) {
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
    }

    private fun applyOrientationLock(showingDeck: Boolean, grid: DeckSession.Grid) {
        val isPhone = resources.configuration.smallestScreenWidthDp < 600
        val desired = when {
            isInMultiWindowMode || !isPhone || !showingDeck -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            grid.columns > grid.rows -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            grid.rows > grid.columns -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
        if (requestedOrientation != desired) {
            requestedOrientation = desired
        }
    }
}
