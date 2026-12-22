package ai.minocorp.openstreamdeck.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.RocketLaunch
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp

@Preview(name = "Deck Grid 5x3", widthDp = 760, heightDp = 360, showBackground = true, backgroundColor = 0xFF000000)
@Composable
private fun DeckGridPreview() {
    MaterialTheme(colorScheme = darkColorScheme()) {
        DeckGrid(
            columns = 5,
            rows = 3,
            spacing = DeckGridMetrics.spacing(5, 3, compact = true),
            modifier = Modifier
                .fillMaxSize()
                .background(DeckColor.deck)
                .padding(DeckSpacing.md),
        ) {
            DeckKey(
                title = "Back",
                icon = DeckKeyIcon.Vector(Icons.AutoMirrored.Rounded.ArrowBack),
                role = DeckKeyRole.Navigation,
            )
            DeckKey(
                title = "Go Live",
                icon = DeckKeyIcon.Vector(Icons.Rounded.RocketLaunch),
                background = KeyColor.of(0x1E6EF4),
            )
            DeckKey(
                title = "Mute",
                icon = DeckKeyIcon.Vector(Icons.Rounded.MicOff),
                background = KeyColor.of(0xFFCC00),
            )
            DeckKey(
                title = "Scenes",
                icon = DeckKeyIcon.Vector(Icons.Rounded.Videocam),
                isFolder = true,
            )
            DeckKey(
                title = "Deploying",
                icon = DeckKeyIcon.Vector(Icons.Rounded.PlayArrow),
                status = DeckKeyStatus.Running,
            )
            DeckKey(
                title = "Build",
                status = DeckKeyStatus.Succeeded,
            )
            DeckKey(
                title = "Deploy",
                status = DeckKeyStatus.Failed("exit 3"),
            )
            DeckKey(title = "Text Only Key")
            DeckKey(
                title = "Offline",
                icon = DeckKeyIcon.Vector(Icons.Rounded.PlayArrow),
                enabled = false,
            )
            repeat(6) { DeckEmptyKey() }
        }
    }
}

@Preview(name = "Brand & Pairing Components", widthDp = 360, showBackground = true, backgroundColor = 0xFF0E0E10)
@Composable
private fun PairingComponentsPreview() {
    MaterialTheme(colorScheme = darkColorScheme()) {
        Column(
            modifier = Modifier.padding(DeckSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(DeckSpacing.lg),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            DeckIconMark(size = 72.dp)
            ComputerRow(name = "Studio Mac", status = ComputerStatus.Connected)
            ComputerRow(name = "Gaming PC", status = ComputerStatus.Connecting)
            ComputerRow(name = "Office Laptop", status = ComputerStatus.NotConnected)
            Box(
                modifier = Modifier
                    .size(160.dp)
                    .background(Color.Black),
                contentAlignment = Alignment.Center,
            ) {
                ScannerFrame(color = DeckColor.success, modifier = Modifier.size(100.dp))
            }
        }
    }
}
