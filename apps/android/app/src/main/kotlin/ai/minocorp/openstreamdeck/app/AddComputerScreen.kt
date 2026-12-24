package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.kit.PairingLink
import ai.minocorp.openstreamdeck.ui.DeckColor
import ai.minocorp.openstreamdeck.ui.DeckSpacing
import ai.minocorp.openstreamdeck.ui.LocalDeckHapticsEnabled
import ai.minocorp.openstreamdeck.ui.LocalDeckReduceMotion
import ai.minocorp.openstreamdeck.ui.ScannerFrame
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.view.HapticFeedbackConstants
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowCircleDown
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material3.Button
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.adaptive.currentWindowAdaptiveInfoV2
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.window.core.layout.WindowSizeClass
import kotlinx.coroutines.delay
import kotlin.math.min as mathMin

private const val FOREIGN_CODE_RESET_MS = 2500L

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddComputerScreen(
    model: AppModel,
    uiState: AppUiState,
    snapshot: DeckSession.Snapshot?,
) {
    val context = LocalContext.current
    val view = LocalView.current
    val hapticsEnabled = LocalDeckHapticsEnabled.current
    val reduceMotion = LocalDeckReduceMotion.current
    val windowSizeClass = currentWindowAdaptiveInfoV2().windowSizeClass
    val isCompactHeight = !windowSizeClass.isHeightAtLeastBreakpoint(WindowSizeClass.HEIGHT_DP_MEDIUM_LOWER_BOUND)

    var foreignCode by remember { mutableStateOf(false) }
    var foreignTrigger by remember { mutableIntStateOf(0) }

    val isBlocked = uiState.pairingLink != null && !uiState.localNetworkAllowed
    val failure = if (uiState.pairingLink != null) {
        (snapshot?.state as? DeckSession.State.Failed)?.failure
    } else {
        null
    }
    val isConnecting = uiState.pairingLink != null && failure == null && !isBlocked
    val isScanning = uiState.isScanning

    BackHandler { model.closeOverlay() }

    LaunchedEffect(foreignTrigger) {
        if (foreignTrigger == 0) return@LaunchedEffect
        if (hapticsEnabled) {
            val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.REJECT
            } else {
                HapticFeedbackConstants.LONG_PRESS
            }
            view.performHapticFeedback(constant)
        }
        delay(FOREIGN_CODE_RESET_MS)
        foreignCode = false
    }

    LaunchedEffect(uiState.didPair, hapticsEnabled) {
        if (uiState.didPair && hapticsEnabled) {
            val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.CONFIRM
            } else {
                HapticFeedbackConstants.KEYBOARD_TAP
            }
            view.performHapticFeedback(constant)
        }
    }

    LaunchedEffect(failure, hapticsEnabled) {
        if (failure != null && hapticsEnabled) {
            val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.REJECT
            } else {
                HapticFeedbackConstants.LONG_PRESS
            }
            view.performHapticFeedback(constant)
        }
    }

    val targetFrameColor = when {
        uiState.didPair -> DeckColor.success
        failure != null || isBlocked -> DeckColor.failure
        isConnecting -> Color(0xFFFFD60A)
        foreignCode -> DeckColor.warning
        else -> Color.White
    }
    val frameColor by animateColorAsState(
        targetValue = targetFrameColor,
        animationSpec = tween(durationMillis = if (reduceMotion) 0 else 200),
        label = "scannerFrameColor",
    )
    val reticleFraction by animateFloatAsState(
        targetValue = if (isScanning) 0.64f else 0.50f,
        animationSpec = if (reduceMotion) snap() else spring(stiffness = Spring.StiffnessMediumLow),
        label = "scannerReticleFraction",
    )

    val failureIcon = when (failure) {
        DeckSession.Failure.Incompatible -> Icons.Rounded.ArrowCircleDown
        DeckSession.Failure.PairingCodeInvalid, DeckSession.Failure.TokenInvalid -> Icons.Rounded.Schedule
        DeckSession.Failure.Unreachable, null -> Icons.Rounded.Close
    }

    val headline = when {
        isBlocked -> stringResource(R.string.local_network_needed)
        failure != null -> stringResource(R.string.couldnt_connect)
        uiState.didPair -> stringResource(R.string.connected)
        isConnecting -> stringResource(R.string.connecting_ellipsis)
        foreignCode -> stringResource(R.string.foreign_code_headline)
        else -> stringResource(R.string.scan_code_headline)
    }

    val detail = when (failure) {
        null -> if (isBlocked) {
            stringResource(R.string.local_network_description)
        } else {
            stringResource(R.string.scan_code_detail)
        }
        DeckSession.Failure.Unreachable -> stringResource(R.string.error_unreachable)
        DeckSession.Failure.Incompatible -> stringResource(R.string.error_incompatible)
        DeckSession.Failure.PairingCodeInvalid, DeckSession.Failure.TokenInvalid ->
            stringResource(R.string.error_code_expired)
    }

    fun handleScanned(raw: String) {
        val parsed = PairingLink.parse(raw)
        if (parsed == null) {
            foreignCode = true
            foreignTrigger += 1
        } else {
            foreignCode = false
            model.pair(parsed)
        }
    }

    fun pastePairingLink() {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val text = clipboard?.primaryClip
            ?.takeIf { it.itemCount > 0 }
            ?.getItemAt(0)
            ?.coerceToText(context)
            ?.toString()
            ?.trim()
            .orEmpty()
        handleScanned(text)
    }

    val viewfinder: @Composable (Modifier) -> Unit = { modifier ->
        BoxWithConstraints(
            modifier = modifier.aspectRatio(1f),
            contentAlignment = Alignment.Center,
        ) {
            val side = min(maxWidth, maxHeight)
            val corner = mathMin(28f, side.value * 0.10f).dp
            val shape = RoundedCornerShape(corner)
            val reticleSide = side * reticleFraction
            val cornerLength = mathMin(36f, reticleSide.value * 0.20f).dp
            val cornerRadius = mathMin(20f, reticleSide.value * 0.11f).dp

            Box(
                modifier = Modifier
                    .size(side)
                    .clip(shape)
                    .background(Color.Black)
                    .border(0.75.dp, Color.White.copy(alpha = 0.08f), shape),
                contentAlignment = Alignment.Center,
            ) {
                if (isScanning) {
                    QrScanner(
                        modifier = Modifier.fillMaxSize(),
                        onCode = ::handleScanned,
                    )
                }

                ScannerFrame(
                    color = frameColor,
                    cornerLength = cornerLength,
                    cornerRadius = cornerRadius,
                    modifier = Modifier.size(reticleSide),
                )

                if (isConnecting) {
                    CircularProgressIndicator(
                        color = Color.White,
                        modifier = Modifier.size(44.dp),
                    )
                }

                AnimatedVisibility(
                    visible = uiState.didPair,
                    enter = if (reduceMotion) fadeIn(tween(150)) else scaleIn(initialScale = 0.6f) + fadeIn(),
                    exit = fadeOut(),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = stringResource(R.string.connected),
                        tint = DeckColor.success,
                        modifier = Modifier.size(mathMin(56f, side.value * 0.24f).dp),
                    )
                }

                AnimatedVisibility(
                    visible = failure != null,
                    enter = fadeIn(tween(if (reduceMotion) 0 else 200)),
                    exit = fadeOut(tween(if (reduceMotion) 0 else 150)),
                ) {
                    Icon(
                        imageVector = failureIcon,
                        contentDescription = null,
                        tint = DeckColor.failure,
                        modifier = Modifier.size(mathMin(48f, side.value * 0.22f).dp),
                    )
                }
            }
        }
    }

    val details: @Composable (Modifier) -> Unit = { modifier ->
        val alignment = if (isCompactHeight) Alignment.Start else Alignment.CenterHorizontally
        val textAlign = if (isCompactHeight) TextAlign.Start else TextAlign.Center
        Column(
            modifier = modifier,
            horizontalAlignment = alignment,
            verticalArrangement = Arrangement.spacedBy(DeckSpacing.sm),
        ) {
            Text(
                text = headline,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onBackground,
                textAlign = textAlign,
            )
            Text(
                text = detail,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = textAlign,
                modifier = Modifier.alpha(if (isScanning || isBlocked || failure != null) 1f else 0f),
            )
            Box(modifier = Modifier.padding(top = DeckSpacing.sm)) {
                when {
                    isBlocked -> {
                        Button(
                            onClick = context::openAppSettings,
                            shape = CircleShape,
                            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 12.dp),
                        ) {
                            Text(stringResource(R.string.open_settings))
                        }
                    }
                    failure != null -> {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(DeckSpacing.sm),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (failure == DeckSession.Failure.Unreachable) {
                                Button(
                                    onClick = model::retryPairing,
                                    shape = CircleShape,
                                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
                                ) {
                                    Text(stringResource(R.string.try_again))
                                }
                                OutlinedButton(
                                    onClick = model::cancelPairing,
                                    shape = CircleShape,
                                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
                                ) {
                                    Text(stringResource(R.string.scan_again))
                                }
                            } else {
                                Button(
                                    onClick = model::cancelPairing,
                                    shape = CircleShape,
                                    contentPadding = PaddingValues(horizontal = 24.dp, vertical = 12.dp),
                                ) {
                                    Text(stringResource(R.string.scan_again))
                                }
                            }
                        }
                    }
                    isScanning -> {
                        FilledTonalButton(
                            onClick = ::pastePairingLink,
                            shape = CircleShape,
                            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 10.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.ContentPaste,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(modifier = Modifier.width(DeckSpacing.sm))
                            Text(stringResource(R.string.paste_link))
                        }
                    }
                }
            }
        }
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
        if (isCompactHeight) {
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
                    .padding(horizontal = DeckSpacing.xl, vertical = DeckSpacing.md),
                horizontalArrangement = Arrangement.spacedBy(DeckSpacing.xl, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                viewfinder(Modifier.heightIn(max = 240.dp))
                details(Modifier.widthIn(max = 320.dp))
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
                    .padding(horizontal = DeckSpacing.xl, vertical = DeckSpacing.sm),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(DeckSpacing.xl),
            ) {
                viewfinder(
                    Modifier
                        .sizeIn(maxWidth = 360.dp, maxHeight = 360.dp)
                        .fillMaxWidth()
                        .weight(1f, fill = false),
                )
                details(Modifier.widthIn(max = 360.dp))
            }
        }
    }
}
