package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.kit.PairingLink
import ai.minocorp.openstreamdeck.ui.DeckSpacing
import ai.minocorp.openstreamdeck.ui.ScannerFrame
import android.os.Build
import android.view.HapticFeedbackConstants
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.Button
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddComputerScreen(
    model: AppModel,
    uiState: AppUiState,
    snapshot: DeckSession.Snapshot?,
) {
    val view = LocalView.current
    var foreignCode by remember { mutableStateOf(false) }

    val failure = if (uiState.pairingLink != null) {
        (snapshot?.state as? DeckSession.State.Failed)?.failure
    } else {
        null
    }
    val isConnecting = uiState.pairingLink != null && failure == null
    val isScanning = uiState.pairingLink == null && !uiState.didPair

    BackHandler { model.closeOverlay() }

    LaunchedEffect(uiState.didPair) {
        if (uiState.didPair) {
            val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.CONFIRM
            } else {
                HapticFeedbackConstants.KEYBOARD_TAP
            }
            view.performHapticFeedback(constant)
        }
    }

    LaunchedEffect(failure) {
        if (failure != null) {
            val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.REJECT
            } else {
                HapticFeedbackConstants.LONG_PRESS
            }
            view.performHapticFeedback(constant)
        }
    }

    val frameSize by animateDpAsState(
        targetValue = if (isScanning) 220.dp else 170.dp,
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
        label = "scannerFrameSize",
    )
    val frameColor by animateColorAsState(
        targetValue = if (isScanning) Color.White else Color(0xFFFFD60A),
        label = "scannerFrameColor",
    )

    val headline = when {
        failure != null -> stringResource(R.string.couldnt_connect)
        uiState.didPair -> stringResource(R.string.connected)
        isConnecting -> stringResource(R.string.connecting_ellipsis)
        foreignCode -> stringResource(R.string.foreign_code_headline)
        else -> stringResource(R.string.scan_code_headline)
    }

    val detail = when (failure) {
        null -> stringResource(R.string.scan_code_detail)
        DeckSession.Failure.Unreachable -> stringResource(R.string.error_unreachable)
        DeckSession.Failure.Incompatible -> stringResource(R.string.error_incompatible)
        DeckSession.Failure.PairingCodeInvalid, DeckSession.Failure.TokenInvalid ->
            stringResource(R.string.error_code_expired)
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            CenterAlignedTopAppBar(
                title = { Text(stringResource(R.string.add_computer)) },
                navigationIcon = {
                    TextButton(onClick = model::closeOverlay) {
                        Text(stringResource(R.string.cancel))
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                ),
            )
        },
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(horizontal = DeckSpacing.xl, vertical = DeckSpacing.sm),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                modifier = Modifier
                    .widthIn(max = 440.dp)
                    .fillMaxWidth()
                    .aspectRatio(1f)
                    .clip(RoundedCornerShape(28.dp))
                    .background(Color.Black),
                contentAlignment = Alignment.Center,
            ) {
                if (isScanning) {
                    QrScanner(
                        modifier = Modifier.fillMaxSize(),
                        onCode = { raw ->
                            val parsed = PairingLink.parse(raw)
                            if (parsed == null) {
                                foreignCode = true
                            } else {
                                foreignCode = false
                                model.pair(parsed)
                            }
                        },
                    )
                }

                ScannerFrame(
                    color = frameColor,
                    modifier = Modifier.size(frameSize),
                )

                if (isConnecting) {
                    CircularProgressIndicator(
                        color = Color.White,
                        modifier = Modifier.size(44.dp),
                    )
                }

                androidx.compose.animation.AnimatedVisibility(
                    visible = uiState.didPair,
                    enter = scaleIn(initialScale = 0.6f) + fadeIn(),
                    exit = fadeOut(),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = stringResource(R.string.connected),
                        tint = Color.White,
                        modifier = Modifier.size(56.dp),
                    )
                }
            }

            Spacer(modifier = Modifier.height(DeckSpacing.xl))

            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(DeckSpacing.sm),
            ) {
                Text(
                    text = headline,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onBackground,
                    textAlign = TextAlign.Center,
                )
                Text(
                    text = detail,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.alpha(if (isScanning || failure != null) 1f else 0f),
                )
                if (failure != null) {
                    Spacer(modifier = Modifier.height(DeckSpacing.sm))
                    Button(onClick = model::cancelPairing) {
                        Text(stringResource(R.string.scan_again))
                    }
                }
            }
        }
    }
}
