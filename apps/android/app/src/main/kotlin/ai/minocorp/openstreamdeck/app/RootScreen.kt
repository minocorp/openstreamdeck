package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.ui.DeckColor
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle

@Composable
fun RootScreen(model: AppModel) {
    val uiState by model.uiState.collectAsStateWithLifecycle()
    val session by model.session.collectAsStateWithLifecycle()
    val snapshot by model.sessionSnapshot.collectAsStateWithLifecycle()

    if (!uiState.loaded) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(DeckColor.deck),
        )
        return
    }

    Box(modifier = Modifier.fillMaxSize()) {
        if (uiState.current == null) {
            WelcomeScreen(onAddComputer = model::openAddComputer)
        } else {
            DeckScreen(
                model = model,
                uiState = uiState,
                session = session,
                snapshot = snapshot,
            )
        }

        AnimatedContent(
            targetState = uiState.overlay,
            transitionSpec = { fadeIn() togetherWith fadeOut() },
            label = "rootOverlay",
        ) { overlay ->
            when (overlay) {
                AppOverlay.None -> Unit
                AppOverlay.AddComputer -> AddComputerScreen(
                    model = model,
                    uiState = uiState,
                    snapshot = snapshot,
                )
                is AppOverlay.Settings -> SettingsFlow(
                    route = overlay.route,
                    model = model,
                    uiState = uiState,
                    snapshot = snapshot,
                )
            }
        }
    }
}
