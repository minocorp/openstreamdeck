package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.ui.DeckColor
import ai.minocorp.openstreamdeck.ui.DeckIconMark
import ai.minocorp.openstreamdeck.ui.DeckSpacing
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

@Composable
fun WelcomeScreen(onAddComputer: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeckColor.deck)
            .safeDrawingPadding()
            .padding(DeckSpacing.xl),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        DeckIconMark(size = 72.dp)
        Spacer(modifier = Modifier.height(DeckSpacing.lg))
        Text(
            text = stringResource(R.string.no_computers),
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
            textAlign = TextAlign.Center,
        )
        Spacer(modifier = Modifier.height(DeckSpacing.sm))
        Text(
            text = stringResource(R.string.no_computers_description),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(max = 320.dp),
        )
        Spacer(modifier = Modifier.height(DeckSpacing.xl))
        Button(
            onClick = onAddComputer,
            shape = CircleShape,
            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 14.dp),
        ) {
            Text(
                text = stringResource(R.string.add_computer),
                style = MaterialTheme.typography.labelLarge,
            )
        }
    }
}
