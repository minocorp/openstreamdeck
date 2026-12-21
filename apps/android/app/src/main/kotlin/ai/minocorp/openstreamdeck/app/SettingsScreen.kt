package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.ui.ComputerRow
import ai.minocorp.openstreamdeck.ui.DeckSpacing
import ai.minocorp.openstreamdeck.ui.label
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource

@Composable
fun SettingsFlow(
    route: SettingsRoute,
    model: AppModel,
    uiState: AppUiState,
    snapshot: DeckSession.Snapshot?,
) {
    when (route) {
        SettingsRoute.Root -> SettingsRootScreen(
            model = model,
            uiState = uiState,
            snapshot = snapshot,
        )
        is SettingsRoute.ComputerDetail -> ComputerDetailScreen(
            computerId = route.id,
            model = model,
            uiState = uiState,
            snapshot = snapshot,
        )
        SettingsRoute.Licenses -> LicensesScreen(
            onBack = { model.navigateSettings(SettingsRoute.Root) },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SettingsRootScreen(
    model: AppModel,
    uiState: AppUiState,
    snapshot: DeckSession.Snapshot?,
) {
    BackHandler { model.closeOverlay() }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            CenterAlignedTopAppBar(
                title = { Text(stringResource(R.string.settings)) },
                actions = {
                    TextButton(onClick = model::closeOverlay) {
                        Text(stringResource(R.string.done))
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                ),
            )
        },
    ) { innerPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
        ) {
            item {
                SectionHeader(stringResource(R.string.computers))
            }
            items(uiState.computers, key = { it.id }) { computer ->
                ListItem(
                    trailingContent = {
                        Icon(
                            imageVector = Icons.Rounded.ChevronRight,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                    modifier = Modifier.clickable {
                        model.navigateSettings(SettingsRoute.ComputerDetail(computer.id))
                    },
                ) {
                    ComputerRow(
                        name = computer.name.ifBlank { computer.id },
                        status = model.statusOf(computer, snapshot),
                    )
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
            }
            item {
                ListItem(
                    leadingContent = {
                        Icon(
                            imageVector = Icons.Rounded.Add,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                    modifier = Modifier.clickable { model.openAddComputer() },
                ) {
                    Text(
                        text = stringResource(R.string.add_computer),
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }

            item {
                SectionHeader("")
                ListItem(
                    supportingContent = { Text(stringResource(R.string.keep_screen_on_description)) },
                    trailingContent = {
                        Switch(
                            checked = uiState.keepAwake,
                            onCheckedChange = model::setKeepAwake,
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                ) {
                    Text(stringResource(R.string.keep_screen_on))
                }
            }

            item {
                SectionHeader("")
                ListItem(
                    trailingContent = {
                        Text(
                            text = BuildConfig.VERSION_NAME,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                ) {
                    Text(stringResource(R.string.version))
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
                ListItem(
                    trailingContent = {
                        Icon(
                            imageVector = Icons.Rounded.ChevronRight,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                    modifier = Modifier.clickable {
                        model.navigateSettings(SettingsRoute.Licenses)
                    },
                ) {
                    Text(stringResource(R.string.open_source_licenses))
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ComputerDetailScreen(
    computerId: String,
    model: AppModel,
    uiState: AppUiState,
    snapshot: DeckSession.Snapshot?,
) {
    val computer = uiState.computers.firstOrNull { it.id == computerId }
    var confirmingRemove by remember { mutableStateOf(false) }

    BackHandler { model.navigateSettings(SettingsRoute.Root) }

    if (computer == null) {
        model.navigateSettings(SettingsRoute.Root)
        return
    }

    val statusText = model.statusOf(computer, snapshot).label()
    val displayName = computer.name.ifBlank { computer.id }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            CenterAlignedTopAppBar(
                title = { Text(displayName) },
                navigationIcon = {
                    IconButton(onClick = { model.navigateSettings(SettingsRoute.Root) }) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                            contentDescription = stringResource(R.string.back),
                        )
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
                .padding(innerPadding),
        ) {
            SectionHeader("")
            ListItem(
                trailingContent = {
                    Text(displayName, color = MaterialTheme.colorScheme.onSurfaceVariant)
                },
                colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
            ) {
                Text(stringResource(R.string.name))
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
            ListItem(
                trailingContent = {
                    Text(statusText, color = MaterialTheme.colorScheme.onSurfaceVariant)
                },
                colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
            ) {
                Text(stringResource(R.string.status))
            }

            if (computer.id != uiState.currentId) {
                SectionHeader("")
                ListItem(
                    colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                    modifier = Modifier.clickable { model.select(computer.id) },
                ) {
                    Text(
                        text = stringResource(R.string.connect_to_this_computer),
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }

            SectionHeader("")
            ListItem(
                colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                modifier = Modifier.clickable { confirmingRemove = true },
            ) {
                Text(
                    text = stringResource(R.string.remove_this_computer),
                    color = MaterialTheme.colorScheme.error,
                )
            }
            Text(
                text = stringResource(R.string.remove_this_computer_footer),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = DeckSpacing.lg, vertical = DeckSpacing.sm),
            )
        }
    }

    if (confirmingRemove) {
        AlertDialog(
            onDismissRequest = { confirmingRemove = false },
            title = { Text(stringResource(R.string.remove_computer_confirm_title)) },
            text = { Text(displayName) },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmingRemove = false
                        model.forget(computer.id)
                    },
                ) {
                    Text(
                        text = stringResource(R.string.remove),
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmingRemove = false }) {
                    Text(stringResource(R.string.cancel))
                }
            },
        )
    }
}

private val OPEN_SOURCE_LICENSES = listOf(
    "AndroidX (Compose, CameraX, DataStore, Lifecycle)" to "Apache-2.0",
    "Google Tink" to "Apache-2.0",
    "Kotlin & Kotlinx (Coroutines, Serialization)" to "Apache-2.0",
    "OkHttp & Okio" to "Apache-2.0",
    "Square Wire" to "Apache-2.0",
    "zxing-cpp" to "Apache-2.0",
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LicensesScreen(onBack: () -> Unit) {
    BackHandler(onBack = onBack)

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            CenterAlignedTopAppBar(
                title = { Text(stringResource(R.string.open_source_licenses)) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                            contentDescription = stringResource(R.string.back),
                        )
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                ),
            )
        },
    ) { innerPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
        ) {
            items(OPEN_SOURCE_LICENSES) { (name, license) ->
                ListItem(
                    trailingContent = {
                        Text(license, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    },
                    colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                ) {
                    Text(name)
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
            }
        }
    }
}

@Composable
private fun SectionHeader(title: String) {
    Text(
        text = title,
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .fillMaxWidth()
            .padding(
                start = DeckSpacing.lg,
                end = DeckSpacing.lg,
                top = DeckSpacing.lg,
                bottom = DeckSpacing.xs,
            ),
    )
}
