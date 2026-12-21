package ai.minocorp.openstreamdeck.app

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val OpenStreamDeckColorScheme = darkColorScheme(
    primary = Color(0xFF1E6EF4),
    onPrimary = Color.White,
    primaryContainer = Color(0xFF163D7A),
    onPrimaryContainer = Color(0xFFD8E6FF),
    secondary = Color(0xFF9EA5B5),
    onSecondary = Color(0xFF141820),
    background = Color(0xFF0E0E10),
    onBackground = Color(0xFFF5F5F7),
    surface = Color(0xFF141417),
    onSurface = Color(0xFFF5F5F7),
    surfaceVariant = Color(0xFF1E1E24),
    onSurfaceVariant = Color(0xFF9B9BA6),
    error = Color(0xFFE9152D),
    onError = Color.White,
)

@Composable
fun OpenStreamDeckTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = OpenStreamDeckColorScheme,
        content = content,
    )
}
