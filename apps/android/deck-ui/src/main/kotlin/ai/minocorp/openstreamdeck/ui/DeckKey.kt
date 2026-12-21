package ai.minocorp.openstreamdeck.ui

import android.os.Build
import android.provider.Settings
import android.view.HapticFeedbackConstants
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt

sealed interface DeckKeyIcon {
    data object None : DeckKeyIcon
    data class Vector(val imageVector: ImageVector) : DeckKeyIcon

    /** Sits on the key like a glyph. */
    data class Glyph(val bitmap: ImageBitmap) : DeckKeyIcon

    /** Covers the whole key, cut to its shape, like an app icon. */
    data class Cover(val bitmap: ImageBitmap) : DeckKeyIcon
}

sealed interface DeckKeyStatus {
    data object Idle : DeckKeyStatus
    data object Running : DeckKeyStatus
    data object Succeeded : DeckKeyStatus
    data class Failed(val message: String?) : DeckKeyStatus
}

private const val CORNER_RATIO = 0.2237f
private const val MINIMUM_TEXT_SP = 11f

@Composable
fun DeckKey(
    title: String,
    modifier: Modifier = Modifier,
    icon: DeckKeyIcon = DeckKeyIcon.None,
    background: KeyColor? = null,
    isFolder: Boolean = false,
    status: DeckKeyStatus = DeckKeyStatus.Idle,
    enabled: Boolean = true,
    onClick: () -> Unit = {},
) {
    val context = LocalContext.current
    val view = LocalView.current
    val interactionSource = remember { MutableInteractionSource() }
    val isPressed by interactionSource.collectIsPressedAsState()
    val reduceMotion = remember(context) {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }

    LaunchedEffect(isPressed) {
        if (isPressed && enabled) {
            view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
        }
    }

    LaunchedEffect(status) {
        when (status) {
            DeckKeyStatus.Succeeded -> {
                val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    HapticFeedbackConstants.CONFIRM
                } else {
                    HapticFeedbackConstants.KEYBOARD_TAP
                }
                view.performHapticFeedback(constant)
            }
            is DeckKeyStatus.Failed -> {
                val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    HapticFeedbackConstants.REJECT
                } else {
                    HapticFeedbackConstants.LONG_PRESS
                }
                view.performHapticFeedback(constant)
            }
            DeckKeyStatus.Idle, DeckKeyStatus.Running -> Unit
        }
    }

    val scale by animateFloatAsState(
        targetValue = if (isPressed && enabled && !reduceMotion) 0.92f else 1f,
        animationSpec = if (isPressed) {
            tween(durationMillis = 60)
        } else {
            spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessMedium)
        },
        label = "deckKeyScale",
    )

    val contentAlpha by animateFloatAsState(
        targetValue = if (enabled) 1f else 0.35f,
        animationSpec = tween(durationMillis = 250),
        label = "deckKeyAlpha",
    )

    val labelText = title.ifEmpty { stringResource(R.string.deck_ui_button) }
    val statusDescription = when (status) {
        DeckKeyStatus.Idle -> ""
        DeckKeyStatus.Running -> stringResource(R.string.deck_ui_running)
        DeckKeyStatus.Succeeded -> stringResource(R.string.deck_ui_done)
        is DeckKeyStatus.Failed -> if (status.message != null) {
            stringResource(R.string.deck_ui_failed_with_message, status.message)
        } else {
            stringResource(R.string.deck_ui_failed)
        }
    }
    val folderHint = if (isFolder) stringResource(R.string.deck_ui_opens_folder) else null

    BoxWithConstraints(
        modifier = modifier
            .aspectRatio(1f)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .alpha(contentAlpha)
            .semantics(mergeDescendants = true) {
                role = Role.Button
                contentDescription = if (folderHint != null) "$labelText, $folderHint" else labelText
                if (statusDescription.isNotEmpty()) {
                    stateDescription = statusDescription
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        val side = min(maxWidth, maxHeight)
        val sideValue = side.value
        val corner = (sideValue * CORNER_RATIO).roundToInt().dp
        val shape = RoundedCornerShape(corner)
        val pad = (sideValue * 0.08f).roundToInt().dp
        val titleSize = (sideValue * 0.10f).coerceIn(MINIMUM_TEXT_SP, 20f)
        val bigTitleSize = (sideValue * 0.17f).coerceIn(MINIMUM_TEXT_SP, 36f)

        val isFailed = status is DeckKeyStatus.Failed
        val isTextOnly = icon is DeckKeyIcon.None
        val coverBitmap = (icon as? DeckKeyIcon.Cover)?.bitmap
        val failedLabel = stringResource(R.string.deck_ui_failed)
        val caption: String? = when {
            status is DeckKeyStatus.Failed -> status.message ?: failedLabel
            title.isEmpty() -> null
            else -> title
        }

        val iconBoxHeight = if (caption == null) side else (sideValue * 0.76f).dp
        val glyphSize = (sideValue * if (caption == null) 0.50f else 0.40f).coerceAtMost(76f).dp

        val targetFill = when {
            isFailed -> KeyColor.Failure.color
            background != null -> background.color
            else -> DeckColor.key
        }
        val fill by animateColorAsState(
            targetValue = targetFill,
            animationSpec = tween(durationMillis = 200),
            label = "deckKeyFill",
        )
        val prefersDarkGlyph = !isFailed && coverBitmap == null && background?.prefersDarkGlyph == true
        val onFill = if (prefersDarkGlyph) Color.Black else Color.White
        val pressedTint = when {
            coverBitmap != null -> Color.Black.copy(alpha = 0.20f)
            prefersDarkGlyph -> Color.Black.copy(alpha = 0.16f)
            else -> Color.White.copy(alpha = 0.14f)
        }

        Box(
            modifier = Modifier
                .size(side)
                .clip(shape)
                .background(fill)
                .clickable(
                    interactionSource = interactionSource,
                    indication = null,
                    enabled = enabled,
                    onClick = onClick,
                ),
        ) {
            if (coverBitmap != null) {
                CoverArt(
                    bitmap = coverBitmap,
                    side = side,
                    hasCaption = caption != null,
                    status = status,
                )
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(iconBoxHeight)
                    .align(Alignment.TopCenter),
                contentAlignment = Alignment.Center,
            ) {
                Crossfade(
                    targetState = status,
                    animationSpec = tween(durationMillis = 200),
                    label = "deckKeyCenter",
                ) { currentStatus ->
                    Box(contentAlignment = Alignment.Center) {
                        when (currentStatus) {
                            DeckKeyStatus.Idle -> KeyArtwork(
                                icon = icon,
                                glyphSize = glyphSize,
                                tint = onFill,
                            )
                            DeckKeyStatus.Running -> CircularProgressIndicator(
                                modifier = Modifier.size(if (sideValue >= 80f) 32.dp else 22.dp),
                                color = onFill,
                                strokeWidth = if (sideValue >= 80f) 3.dp else 2.5.dp,
                            )
                            DeckKeyStatus.Succeeded -> Icon(
                                imageVector = Icons.Rounded.Check,
                                contentDescription = null,
                                tint = if (background == null && coverBitmap == null) DeckColor.success else onFill,
                                modifier = Modifier.size(glyphSize),
                            )
                            is DeckKeyStatus.Failed -> Icon(
                                imageVector = Icons.Rounded.Close,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(glyphSize),
                            )
                        }
                    }
                }
            }

            if (caption != null) {
                if (isTextOnly && status == DeckKeyStatus.Idle) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(pad),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = caption,
                            color = onFill,
                            fontWeight = FontWeight.Bold,
                            textAlign = TextAlign.Center,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                            autoSize = TextAutoSize.StepBased(
                                minFontSize = MINIMUM_TEXT_SP.sp,
                                maxFontSize = bigTitleSize.sp,
                                stepSize = 1.sp,
                            ),
                        )
                    }
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(
                                start = (pad.value * 0.75f).roundToInt().dp,
                                end = (pad.value * 0.75f).roundToInt().dp,
                                bottom = pad,
                            ),
                        contentAlignment = Alignment.BottomCenter,
                    ) {
                        Text(
                            text = caption,
                            color = onFill,
                            fontWeight = FontWeight.SemiBold,
                            textAlign = TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            autoSize = TextAutoSize.StepBased(
                                minFontSize = MINIMUM_TEXT_SP.sp,
                                maxFontSize = titleSize.sp,
                                stepSize = 1.sp,
                            ),
                        )
                    }
                }
            }

            if (isFolder) {
                Icon(
                    imageVector = Icons.Rounded.ChevronRight,
                    contentDescription = null,
                    tint = onFill.copy(alpha = 0.85f),
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(pad)
                        .size((titleSize * 1.1f).dp)
                        .then(
                            if (coverBitmap != null) Modifier.shadow(2.dp) else Modifier
                        ),
                )
            }

            if (isPressed && enabled) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(pressedTint),
                )
            }
        }
    }
}

@Composable
private fun CoverArt(
    bitmap: ImageBitmap,
    side: Dp,
    hasCaption: Boolean,
    status: DeckKeyStatus,
) {
    Box(modifier = Modifier.size(side)) {
        Image(
            bitmap = bitmap,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
        if (hasCaption) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height((side.value * 0.55f).dp)
                    .align(Alignment.BottomCenter)
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(Color.Transparent, Color.Black.copy(alpha = 0.60f)),
                        ),
                    ),
            )
        }
        when (status) {
            is DeckKeyStatus.Failed -> Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(KeyColor.Failure.color.copy(alpha = 0.90f)),
            )
            DeckKeyStatus.Running, DeckKeyStatus.Succeeded -> Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.55f)),
            )
            DeckKeyStatus.Idle -> Unit
        }
    }
}

@Composable
private fun KeyArtwork(
    icon: DeckKeyIcon,
    glyphSize: Dp,
    tint: Color,
) {
    when (icon) {
        is DeckKeyIcon.Vector -> Icon(
            imageVector = icon.imageVector,
            contentDescription = null,
            tint = tint,
            modifier = Modifier.size(glyphSize),
        )
        is DeckKeyIcon.Glyph -> Image(
            bitmap = icon.bitmap,
            contentDescription = null,
            contentScale = ContentScale.Fit,
            modifier = Modifier.size((glyphSize.value * 1.6f).dp),
        )
        is DeckKeyIcon.Cover, DeckKeyIcon.None -> Unit
    }
}

@Composable
fun DeckEmptyKey(modifier: Modifier = Modifier) {
    BoxWithConstraints(
        modifier = modifier
            .aspectRatio(1f)
            .clearAndSetSemantics { hideFromAccessibility() },
        contentAlignment = Alignment.Center,
    ) {
        val side = min(maxWidth, maxHeight)
        val corner = (side.value * CORNER_RATIO).roundToInt().dp
        Box(
            modifier = Modifier
                .size(side)
                .clip(RoundedCornerShape(corner))
                .background(DeckColor.emptyKey),
        )
    }
}
