package ai.minocorp.openstreamdeck.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.min

enum class ComputerStatus {
    Connected,
    Connecting,
    NotConnected,
}

@Composable
fun ComputerStatus.label(): String = when (this) {
    ComputerStatus.Connected -> stringResource(R.string.deck_ui_connected)
    ComputerStatus.Connecting -> stringResource(R.string.deck_ui_connecting)
    ComputerStatus.NotConnected -> stringResource(R.string.deck_ui_not_connected)
}

@Composable
fun ComputerStatus.indicatorColor(): Color = when (this) {
    ComputerStatus.Connected -> DeckColor.success
    ComputerStatus.Connecting -> DeckColor.warning
    ComputerStatus.NotConnected -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.45f)
}

@Composable
fun ComputerStatusBadge(
    status: ComputerStatus,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier.semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DeckSpacing.sm),
    ) {
        if (status == ComputerStatus.Connecting) {
            CircularProgressIndicator(
                modifier = Modifier.size(14.dp),
                strokeWidth = 2.dp,
            )
        } else {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(status.indicatorColor()),
            )
        }
        Text(
            text = status.label(),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
        )
    }
}

@Composable
fun ComputerRow(
    name: String,
    status: ComputerStatus,
    modifier: Modifier = Modifier,
) {
    // With large text the status goes below the name, rather than cutting the name short.
    FlowRow(
        modifier = modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {},
        itemVerticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = name,
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(end = DeckSpacing.sm),
        )
        ComputerStatusBadge(status = status)
    }
}

@Composable
fun ScannerFrame(
    color: Color,
    modifier: Modifier = Modifier,
    cornerLength: Dp = 36.dp,
    cornerRadius: Dp = 20.dp,
    strokeWidth: Dp = 4.dp,
) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val l = min(cornerLength.toPx(), min(w, h) / 2f)
        val r = min(cornerRadius.toPx(), l)

        val path = Path().apply {
            // Top-left
            moveTo(0f, l)
            lineTo(0f, r)
            quadraticTo(0f, 0f, r, 0f)
            lineTo(l, 0f)

            // Top-right
            moveTo(w - l, 0f)
            lineTo(w - r, 0f)
            quadraticTo(w, 0f, w, r)
            lineTo(w, l)

            // Bottom-right
            moveTo(w, h - l)
            lineTo(w, h - r)
            quadraticTo(w, h, w - r, h)
            lineTo(w - l, h)

            // Bottom-left
            moveTo(l, h)
            lineTo(r, h)
            quadraticTo(0f, h, 0f, h - r)
            lineTo(0f, h - l)
        }

        drawPath(
            path = path,
            color = color,
            style = Stroke(width = strokeWidth.toPx(), cap = StrokeCap.Round),
        )
    }
}
