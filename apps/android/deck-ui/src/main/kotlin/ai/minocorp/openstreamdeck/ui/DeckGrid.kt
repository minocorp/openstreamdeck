package ai.minocorp.openstreamdeck.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

data class DeckGridMetrics(
    val columns: Int,
    val rows: Int,
    val side: Int,
) {
    companion object {
        /** Largest square key side length that lays out `columns` by `rows` inside `width` x `height`. */
        fun fitting(
            columns: Int,
            rows: Int,
            width: Float,
            height: Float,
            spacing: Float,
        ): DeckGridMetrics {
            val safeColumns = max(columns, 1)
            val safeRows = max(rows, 1)
            val w = (width - spacing * (safeColumns - 1)) / safeColumns
            val h = (height - spacing * (safeRows - 1)) / safeRows
            val side = floor(max(0f, min(w, h))).toInt()
            return DeckGridMetrics(columns = safeColumns, rows = safeRows, side = side)
        }

        /** Adaptive gap between keys that tightens on dense grids so keys stay comfortable to hit. */
        fun spacing(
            columns: Int,
            rows: Int,
            compact: Boolean,
        ): Dp {
            val dense = max(columns, rows)
            if (compact) {
                if (dense >= 8) return 6.dp
                if (dense >= 6) return 8.dp
                return DeckSpacing.md
            }
            if (dense >= 7) return 10.dp
            return DeckSpacing.md
        }
    }
}

/** Square keys on a fixed grid, centered in the available space. Children fill in reading order. */
@Composable
fun DeckGrid(
    modifier: Modifier = Modifier,
    columns: Int = 5,
    rows: Int = 3,
    spacing: Dp = DeckSpacing.md,
    content: @Composable () -> Unit,
) {
    Layout(content = content, modifier = modifier) { measurables, constraints ->
        val spacingPx = spacing.roundToPx()
        val width = if (constraints.hasBoundedWidth) constraints.maxWidth else 390
        val height = if (constraints.hasBoundedHeight) constraints.maxHeight else 640

        val metrics = DeckGridMetrics.fitting(
            columns = columns,
            rows = rows,
            width = width.toFloat(),
            height = height.toFloat(),
            spacing = spacingPx.toFloat(),
        )
        val cellConstraints = Constraints.fixed(metrics.side, metrics.side)
        val capacity = metrics.columns * metrics.rows
        val placeables = measurables.take(capacity).map { it.measure(cellConstraints) }

        val gridWidth = metrics.columns * metrics.side + (metrics.columns - 1) * spacingPx
        val gridHeight = metrics.rows * metrics.side + (metrics.rows - 1) * spacingPx
        val originX = (width - gridWidth) / 2
        val originY = (height - gridHeight) / 2

        layout(width, height) {
            placeables.forEachIndexed { index, placeable ->
                val col = index % metrics.columns
                val row = index / metrics.columns
                placeable.placeRelative(
                    x = originX + col * (metrics.side + spacingPx),
                    y = originY + row * (metrics.side + spacingPx),
                )
            }
        }
    }
}
