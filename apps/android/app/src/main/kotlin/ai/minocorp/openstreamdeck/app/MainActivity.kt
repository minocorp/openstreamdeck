package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.DeckSession
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle

class MainActivity : ComponentActivity() {
    private val app: OpenStreamDeckApp
        get() = application as OpenStreamDeckApp

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )
        handleIntent(intent)

        val model = app.model
        setContent {
            val uiState by model.uiState.collectAsStateWithLifecycle()
            val snapshot by model.sessionSnapshot.collectAsStateWithLifecycle()

            val showingDeck = uiState.loaded && uiState.current != null && uiState.overlay == AppOverlay.None
            val activeGrid = if (snapshot?.profile != null) snapshot!!.grid else uiState.lastGrid

            LaunchedEffect(uiState.keepAwake) {
                if (uiState.keepAwake) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }

            LaunchedEffect(showingDeck) {
                applySystemBarVisibility(immersive = showingDeck)
            }

            LaunchedEffect(showingDeck, activeGrid) {
                if (showingDeck && snapshot?.profile != null) {
                    model.rememberGrid(activeGrid)
                }
                applyOrientationLock(showingDeck = showingDeck, grid = activeGrid)
            }

            OpenStreamDeckTheme {
                RootScreen(model = model)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        val data = intent?.dataString ?: return
        app.model.openDeepLink(data)
    }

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
            !isPhone || !showingDeck -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            grid.columns > grid.rows -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            grid.rows > grid.columns -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
        if (requestedOrientation != desired) {
            requestedOrientation = desired
        }
    }
}
