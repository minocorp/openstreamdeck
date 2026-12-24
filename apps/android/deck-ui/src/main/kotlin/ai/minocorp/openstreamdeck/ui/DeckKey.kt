package ai.minocorp.openstreamdeck.ui

import android.os.Build
import android.view.HapticFeedbackConstants
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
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
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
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
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.max
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import kotlin.math.min as mathMin
import kotlin.math.roundToInt

@Immutable
sealed interface DeckKeyIcon {
    data object None : DeckKeyIcon
    data class Vector(val imageVector: ImageVector) : DeckKeyIcon

    /** Sits on the key like a glyph. */
    data class Glyph(val bitmap: ImageBitmap) : DeckKeyIcon

    /** Covers the whole key, cut to its shape, like an app icon. */
    data class Cover(val bitmap: ImageBitmap) : DeckKeyIcon
}

enum class DeckKeyRole {
    Action,
    Navigation,
}

@Immutable
sealed interface DeckKeyStatus {
    data object Idle : DeckKeyStatus
    data object Running : DeckKeyStatus
    data object Succeeded : DeckKeyStatus
    data class Failed(val message: String?) : DeckKeyStatus
}

private const val CORNER_RATIO = 0.2237f
private const val MINIMUM_TEXT_SP = 10f
private val SMALLEST_WORD = 7.dp
private val LINE_HEIGHT = 1.25.em
private val WORD_BREAKS = Regex("[\\s\\p{IsIdeographic}\\p{IsHiragana}\\p{IsKatakana}]+|(?<=-)")

@Composable
fun DeckKey(
    title: String,
    modifier: Modifier = Modifier,
    icon: DeckKeyIcon = DeckKeyIcon.None,
    background: KeyColor? = null,
    isFolder: Boolean = false,
    role: DeckKeyRole = DeckKeyRole.Action,
    status: DeckKeyStatus = DeckKeyStatus.Idle,
    /** What a screen reader calls a key that has no title. */
    untitledName: String = "",
    enabled: Boolean = true,
    onClick: () -> Unit = {},
) {
    val view = LocalView.current
    val hapticsEnabled = LocalDeckHapticsEnabled.current
    val reduceMotion = LocalDeckReduceMotion.current
    val interactionSource = remember { MutableInteractionSource() }
    val isPressed by interactionSource.collectIsPressedAsState()

    LaunchedEffect(isPressed, hapticsEnabled, enabled) {
        if (isPressed && enabled && hapticsEnabled) {
            val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                HapticFeedbackConstants.VIRTUAL_KEY
            } else {
                HapticFeedbackConstants.KEYBOARD_TAP
            }
            view.performHapticFeedback(constant)
        }
    }

    LaunchedEffect(status, hapticsEnabled) {
        if (!hapticsEnabled) return@LaunchedEffect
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
        animationSpec = when {
            reduceMotion -> snap()
            isPressed -> tween(durationMillis = 60)
            else -> spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessMedium)
        },
        label = "deckKeyScale",
    )

    val contentAlpha by animateFloatAsState(
        targetValue = if (enabled) 1f else 0.35f,
        animationSpec = tween(durationMillis = if (reduceMotion) 0 else 250),
        label = "deckKeyAlpha",
    )

    val labelText = title.ifEmpty { untitledName }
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
    val actionHint = when {
        isFolder -> stringResource(R.string.deck_ui_opens_folder)
        role == DeckKeyRole.Navigation -> stringResource(R.string.deck_ui_closes_folder)
        else -> null
    }

    BoxWithConstraints(
        modifier = modifier
            .aspectRatio(1f)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .alpha(contentAlpha)
            .semantics(mergeDescendants = true) {
                this.role = Role.Button
                contentDescription = if (actionHint != null) "$labelText, $actionHint" else labelText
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
        val pad = max(4.dp, (sideValue * 0.08f).roundToInt().dp)
        val horizontalPad = max(3.dp, (pad.value * 0.75f).roundToInt().dp)
        val folderInset = max(6.dp, (sideValue * 0.11f).roundToInt().dp)
        val titleSize = (sideValue * 0.11f).coerceIn(MINIMUM_TEXT_SP, 20f)
        val bigTitleSize = (sideValue * 0.18f).coerceIn(MINIMUM_TEXT_SP, 36f)
        val smallestTitle = (titleSize * 0.75f).coerceAtLeast(MINIMUM_TEXT_SP)

        val isFailed = status is DeckKeyStatus.Failed
        val isTextOnly = icon is DeckKeyIcon.None
        val coverBitmap = (icon as? DeckKeyIcon.Cover)?.bitmap
        val failedLabel = stringResource(R.string.deck_ui_failed)
        val caption: String? = when {
            status is DeckKeyStatus.Failed -> status.message ?: failedLabel
            title.isEmpty() -> null
            else -> title
        }
        val maxGlyphSize = mathMin(sideValue * if (caption == null) 0.50f else 0.40f, 76f)

        val targetFill = when {
            isFailed -> KeyColor.Failure.color
            role == DeckKeyRole.Navigation -> DeckColor.navigationKey
            background != null -> background.color
            else -> DeckColor.key
        }
        val fill by animateColorAsState(
            targetValue = targetFill,
            animationSpec = tween(durationMillis = if (reduceMotion) 0 else 200),
            label = "deckKeyFill",
        )
        val prefersDarkGlyph = !isFailed && coverBitmap == null &&
            role != DeckKeyRole.Navigation && background?.prefersDarkGlyph == true
        val onFill = if (prefersDarkGlyph) Color.Black else Color.White
        val captionColor = if (role == DeckKeyRole.Navigation && status == DeckKeyStatus.Idle) {
            Color.White.copy(alpha = 0.82f)
        } else {
            onFill
        }
        val pressedTint = when {
            coverBitmap != null -> Color.Black.copy(alpha = 0.22f)
            prefersDarkGlyph -> Color.Black.copy(alpha = 0.16f)
            else -> Color.White.copy(alpha = 0.14f)
        }
        val hairlineBrush = remember(coverBitmap != null, role, prefersDarkGlyph) {
            when {
                coverBitmap != null -> Brush.verticalGradient(
                    listOf(Color.White.copy(alpha = 0.16f), Color.White.copy(alpha = 0.06f)),
                )
                role == DeckKeyRole.Navigation -> Brush.verticalGradient(
                    listOf(Color.White.copy(alpha = 0.18f), Color.White.copy(alpha = 0.08f)),
                )
                prefersDarkGlyph -> Brush.verticalGradient(
                    listOf(Color.Black.copy(alpha = 0.08f), Color.Black.copy(alpha = 0.03f)),
                )
                else -> Brush.verticalGradient(
                    listOf(Color.White.copy(alpha = 0.14f), Color.White.copy(alpha = 0.04f)),
                )
            }
        }

        // Text that sizes itself keeps its old size when only the key around it changes.
        key(side) {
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

                when {
                    isTextOnly && status == DeckKeyStatus.Idle -> {
                        if (caption != null) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(pad),
                                contentAlignment = Alignment.Center,
                            ) {
                                val fit = fitCaption(caption, bigTitleSize, FontWeight.Bold, side - pad * 2, lines = 3)
                                Text(
                                    text = caption,
                                    color = captionColor,
                                    fontWeight = FontWeight.Bold,
                                    textAlign = TextAlign.Center,
                                    maxLines = fit.lines,
                                    overflow = TextOverflow.Ellipsis,
                                    autoSize = shrinking(from = fit.size, to = MINIMUM_TEXT_SP),
                                    lineHeight = LINE_HEIGHT,
                                )
                            }
                        }
                    }
                    coverBitmap != null && status == DeckKeyStatus.Idle -> {
                        if (caption != null) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(
                                        start = horizontalPad,
                                        end = horizontalPad,
                                        bottom = pad,
                                    ),
                                contentAlignment = Alignment.BottomCenter,
                            ) {
                                val fit = fitCaption(caption, titleSize, FontWeight.SemiBold, side - horizontalPad * 2, lines = 2)
                                Text(
                                    text = caption,
                                    color = Color.White,
                                    fontWeight = FontWeight.SemiBold,
                                    textAlign = TextAlign.Center,
                                    maxLines = fit.lines,
                                    overflow = TextOverflow.Ellipsis,
                                    style = LocalTextStyle.current.copy(
                                        shadow = Shadow(
                                            color = Color.Black.copy(alpha = 0.65f),
                                            offset = Offset(0f, 1.5f),
                                            blurRadius = 4f,
                                        ),
                                    ),
                                    autoSize = shrinking(from = fit.size, to = smallestTitle),
                                    lineHeight = LINE_HEIGHT,
                                )
                            }
                        }
                    }
                    else -> {
                        val verticalSpacing = max(2.dp, (sideValue * 0.04f).roundToInt().dp)
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = horizontalPad, vertical = pad),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(verticalSpacing),
                        ) {
                            BoxWithConstraints(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxWidth(),
                                contentAlignment = Alignment.Center,
                            ) {
                                val availW = maxWidth.value
                                val availH = maxHeight.value
                                val fittedGlyph = mathMin(
                                    maxGlyphSize,
                                    mathMin(availH * 0.78f, availW * 0.72f),
                                ).coerceAtLeast(12f).dp

                                Crossfade(
                                    targetState = status,
                                    animationSpec = tween(durationMillis = if (reduceMotion) 0 else 200),
                                    label = "deckKeyCenter",
                                ) { currentStatus ->
                                    Box(contentAlignment = Alignment.Center) {
                                        when (currentStatus) {
                                            DeckKeyStatus.Idle -> KeyArtwork(
                                                icon = icon,
                                                availableWidth = availW,
                                                availableHeight = availH,
                                                maxGlyphSize = maxGlyphSize,
                                                glyphSize = fittedGlyph,
                                                tint = if (role == DeckKeyRole.Navigation) {
                                                    Color.White.copy(alpha = 0.88f)
                                                } else {
                                                    onFill
                                                },
                                            )
                                            DeckKeyStatus.Running -> {
                                                val largeSpinner = availH >= 44f && sideValue >= 80f
                                                CircularProgressIndicator(
                                                    modifier = Modifier.size(if (largeSpinner) 30.dp else 20.dp),
                                                    color = onFill,
                                                    strokeWidth = if (largeSpinner) 3.dp else 2.25.dp,
                                                )
                                            }
                                            DeckKeyStatus.Succeeded -> Icon(
                                                imageVector = Icons.Rounded.Check,
                                                contentDescription = null,
                                                tint = if (background == null && coverBitmap == null) DeckColor.success else onFill,
                                                modifier = Modifier.size(fittedGlyph),
                                            )
                                            is DeckKeyStatus.Failed -> Icon(
                                                imageVector = Icons.Rounded.Close,
                                                contentDescription = null,
                                                tint = Color.White,
                                                modifier = Modifier.size(fittedGlyph),
                                            )
                                        }
                                    }
                                }
                            }

                            if (caption != null) {
                                val fit = fitCaption(caption, titleSize, FontWeight.SemiBold, side - horizontalPad * 2, lines = 2)
                                Text(
                                    text = caption,
                                    color = captionColor,
                                    fontWeight = FontWeight.SemiBold,
                                    textAlign = TextAlign.Center,
                                    maxLines = fit.lines,
                                    overflow = TextOverflow.Ellipsis,
                                    autoSize = shrinking(from = fit.size, to = smallestTitle),
                                    lineHeight = LINE_HEIGHT,
                                )
                            }
                        }
                    }
                }

                if (isFolder) {
                    val chevronSize = max(9.dp, (titleSize * 1.05f).dp)
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(folderInset),
                    ) {
                        if (coverBitmap != null) {
                            Icon(
                                imageVector = Icons.Rounded.ChevronRight,
                                contentDescription = null,
                                tint = Color.Black.copy(alpha = 0.65f),
                                modifier = Modifier
                                    .offset(y = 1.dp)
                                    .size(chevronSize),
                            )
                        }
                        Icon(
                            imageVector = Icons.Rounded.ChevronRight,
                            contentDescription = null,
                            tint = onFill.copy(alpha = 0.85f),
                            modifier = Modifier.size(chevronSize),
                        )
                    }
                }

                if (isPressed && enabled) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(pressedTint),
                    )
                }

                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .border(width = 0.75.dp, brush = hairlineBrush, shape = shape),
                )
            }
        }
    }
}

private class CaptionFit(val size: Float, val lines: Int)

/** The size, at most [size], at which no word of the caption is broken over two lines. */
@Composable
private fun fitCaption(caption: String, size: Float, weight: FontWeight, width: Dp, lines: Int): CaptionFit {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val style = LocalTextStyle.current.copy(fontWeight = weight)
    return remember(caption, size, width, lines, style, density) {
        // Chinese and Japanese may break between any two characters.
        val words = caption.split(WORD_BREAKS).filter { it.isNotEmpty() }
        val available = with(density) { width.roundToPx() }
        val smallest = with(density) { SMALLEST_WORD.toSp().value }
        fun isTooWide(at: Float) =
            words.any { measurer.measure(it, style.copy(fontSize = at.sp), maxLines = 1).size.width > available }
        var fitted = size
        while (fitted > smallest && isTooWide(fitted)) fitted -= 0.5f
        CaptionFit(fitted, if (isTooWide(fitted)) 1 else lines)
    }
}

private fun shrinking(from: Float, to: Float): TextAutoSize =
    TextAutoSize.StepBased(minFontSize = mathMin(from, to).sp, maxFontSize = from.sp, stepSize = 0.5.sp)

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
                    .height((side.value * 0.62f).dp)
                    .align(Alignment.BottomCenter)
                    .background(
                        Brush.verticalGradient(
                            0.0f to Color.Transparent,
                            0.38f to Color.Black.copy(alpha = 0.14f),
                            0.72f to Color.Black.copy(alpha = 0.55f),
                            1.0f to Color.Black.copy(alpha = 0.80f),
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
    availableWidth: Float,
    availableHeight: Float,
    maxGlyphSize: Float,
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
        is DeckKeyIcon.Glyph -> {
            val maxImageSide = mathMin(maxGlyphSize * 1.6f, mathMin(availableWidth, availableHeight))
                .coerceAtLeast(0f).dp
            Image(
                bitmap = icon.bitmap,
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier.size(maxImageSide),
            )
        }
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
        val shape = RoundedCornerShape(corner)
        Box(
            modifier = Modifier
                .size(side)
                .clip(shape)
                .background(DeckColor.emptyKey)
                .border(width = 0.75.dp, color = DeckColor.emptyKeyBorder, shape = shape),
        )
    }
}
