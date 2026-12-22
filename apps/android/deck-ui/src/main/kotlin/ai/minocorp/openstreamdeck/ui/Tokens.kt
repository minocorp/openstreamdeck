package ai.minocorp.openstreamdeck.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.min
import kotlin.math.roundToInt

object DeckSpacing {
    val xs = 4.dp
    val sm = 8.dp
    val md = 12.dp
    val lg = 16.dp
    val xl = 24.dp
}

object DeckColor {
    val deck = Color.Black
    val key = Color(0xFF1F1F1F)
    val navigationKey = Color(0xFF171717)
    val emptyKey = Color(0xFF0C0C0C)
    val emptyKeyBorder = Color.White.copy(alpha = 0.055f)
    val accent = Color(0xFF1E6EF4)
    val success = Color(0xFF34C759)
    val warning = Color(0xFFFF9F0A)
    val failure = Color(0xFFE9152D)
}

/** Whether DeckUI components should emit tactile haptic feedback. */
val LocalDeckHapticsEnabled = staticCompositionLocalOf { true }

/** Whether DeckUI components should reduce or omit motion animations. */
val LocalDeckReduceMotion = staticCompositionLocalOf { false }

/** Brand mark showing the 3x3 key grid with the illuminated blue center key. */
@Composable
fun DeckIconMark(
    modifier: Modifier = Modifier,
    size: Dp = 72.dp,
) {
    val corner = (size.value * 0.2237f).roundToInt().dp
    val shape = RoundedCornerShape(corner)
    val backgroundBrush = Brush.verticalGradient(
        colors = listOf(Color(0xFF212121), Color(0xFF161616)),
    )

    Canvas(
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(backgroundBrush)
            .border(width = 0.75.dp, color = Color.White.copy(alpha = 0.10f), shape = shape)
            .clearAndSetSemantics { hideFromAccessibility() },
    ) {
        val side = min(this.size.width, this.size.height)
        val scale = side / 1024f
        val cell = 192f * scale
        val radius = 44f * scale
        val origins = floatArrayOf(188f, 416f, 644f)

        for (row in 0 until 3) {
            for (col in 0 until 3) {
                val color = if (row == 1 && col == 1) {
                    DeckColor.accent
                } else {
                    Color.White.copy(alpha = 0.18f)
                }
                drawRoundRect(
                    color = color,
                    topLeft = Offset(origins[col] * scale, origins[row] * scale),
                    size = Size(cell, cell),
                    cornerRadius = CornerRadius(radius, radius),
                )
            }
        }
    }
}
