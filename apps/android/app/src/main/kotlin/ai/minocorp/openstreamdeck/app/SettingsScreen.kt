package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.ui.ComputerRow
import ai.minocorp.openstreamdeck.ui.ComputerStatus
import ai.minocorp.openstreamdeck.ui.ComputerStatusBadge
import ai.minocorp.openstreamdeck.ui.DeckSpacing
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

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
    var editingDeviceName by remember { mutableStateOf(false) }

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
            contentPadding = PaddingValues(
                start = DeckSpacing.lg,
                end = DeckSpacing.lg,
                top = DeckSpacing.sm,
                bottom = DeckSpacing.xl,
            ),
        ) {
            item(key = "computers_section") {
                SectionHeader(stringResource(R.string.computers))
                SettingsGroupCard {
                    uiState.computers.forEach { computer ->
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
                                name = computer.displayName,
                                status = model.statusOf(computer, snapshot),
                            )
                        }
                        SettingsDivider()
                    }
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
            }

            item(key = "deck_section") {
                SectionHeader(stringResource(R.string.deck))
                SettingsGroupCard {
                    ListItem(
                        trailingContent = {
                            Switch(
                                checked = uiState.keepAwake,
                                onCheckedChange = null,
                            )
                        },
                        colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                        modifier = Modifier.toggleable(
                            value = uiState.keepAwake,
                            role = Role.Switch,
                            onValueChange = model::setKeepAwake,
                        ),
                    ) {
                        Text(stringResource(R.string.keep_screen_on))
                    }
                    SettingsDivider()
                    ListItem(
                        trailingContent = {
                            Switch(
                                checked = uiState.hapticsEnabled,
                                onCheckedChange = null,
                            )
                        },
                        colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                        modifier = Modifier.toggleable(
                            value = uiState.hapticsEnabled,
                            role = Role.Switch,
                            onValueChange = model::setHapticsEnabled,
                        ),
                    ) {
                        Text(stringResource(R.string.haptic_feedback))
                    }
                    SettingsDivider()
                    ListItem(
                        trailingContent = {
                            Text(
                                text = uiState.effectiveDeviceName,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        },
                        colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                        modifier = Modifier.clickable { editingDeviceName = true },
                    ) {
                        Text(stringResource(R.string.device_name))
                    }
                }
                SectionFooter(stringResource(R.string.deck_settings_footer))
            }

            item(key = "about_section") {
                SectionHeader(stringResource(R.string.about))
                SettingsGroupCard {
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
                    SettingsDivider()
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

    if (editingDeviceName) {
        DeviceNameDialog(
            initialValue = uiState.customDeviceName,
            placeholder = uiState.defaultDeviceName,
            onDismiss = { editingDeviceName = false },
            onSave = { updated ->
                editingDeviceName = false
                model.updateDeviceName(updated)
            },
        )
    }
}

@Composable
private fun DeviceNameDialog(
    initialValue: String,
    placeholder: String,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
) {
    var draft by remember(initialValue) { mutableStateOf(initialValue) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.device_name)) },
        text = {
            Column {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    singleLine = true,
                    placeholder = { Text(placeholder) },
                    trailingIcon = if (draft.isNotEmpty()) {
                        {
                            IconButton(onClick = { draft = "" }) {
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = stringResource(R.string.clear),
                                )
                            }
                        }
                    } else null,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { onSave(draft) }),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { onSave(draft) }) {
                Text(stringResource(R.string.save))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(stringResource(R.string.cancel))
            }
        },
    )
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

    LaunchedEffect(computer) {
        if (computer == null) {
            model.navigateSettings(SettingsRoute.Root)
        }
    }
    if (computer == null) return

    val status = model.statusOf(computer, snapshot)
    val displayName = computer.displayName

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            CenterAlignedTopAppBar(
                title = {
                    Text(
                        text = displayName,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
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
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
            contentPadding = PaddingValues(
                start = DeckSpacing.lg,
                end = DeckSpacing.lg,
                top = DeckSpacing.md,
                bottom = DeckSpacing.xl,
            ),
        ) {
            item(key = "info") {
                SettingsGroupCard {
                    ListItem(
                        trailingContent = {
                            Text(
                                text = displayName,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        },
                        colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                    ) {
                        Text(stringResource(R.string.name))
                    }
                    SettingsDivider()
                    ListItem(
                        trailingContent = {
                            ComputerStatusBadge(status = status)
                        },
                        colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                    ) {
                        Text(stringResource(R.string.status))
                    }
                }
            }

            if (computer.id != uiState.currentId) {
                item(key = "connect") {
                    SettingsGroupCard(modifier = Modifier.padding(top = DeckSpacing.lg)) {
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
                }
            } else if (status != ComputerStatus.Connected) {
                item(key = "reconnect") {
                    SettingsGroupCard(modifier = Modifier.padding(top = DeckSpacing.lg)) {
                        ListItem(
                            colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                            modifier = Modifier.clickable { model.reconnect() },
                        ) {
                            Text(
                                text = stringResource(R.string.reconnect),
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                }
            }

            item(key = "remove") {
                SettingsGroupCard(modifier = Modifier.padding(top = DeckSpacing.lg)) {
                    ListItem(
                        colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                        modifier = Modifier.clickable { confirmingRemove = true },
                    ) {
                        Text(
                            text = stringResource(R.string.remove_this_computer),
                            color = MaterialTheme.colorScheme.error,
                        )
                    }
                }
                SectionFooter(stringResource(R.string.remove_this_computer_footer))
            }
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
            contentPadding = PaddingValues(
                start = DeckSpacing.lg,
                end = DeckSpacing.lg,
                top = DeckSpacing.md,
                bottom = DeckSpacing.xl,
            ),
        ) {
            item {
                SettingsGroupCard {
                    OPEN_SOURCE_LICENSES.forEachIndexed { index, (name, license) ->
                        ListItem(
                            trailingContent = {
                                Text(license, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            },
                            colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                        ) {
                            Text(name)
                        }
                        if (index < OPEN_SOURCE_LICENSES.lastIndex) {
                            SettingsDivider()
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsGroupCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
    ) {
        Column(content = content)
    }
}

@Composable
private fun SettingsDivider() {
    HorizontalDivider(
        modifier = Modifier.padding(horizontal = DeckSpacing.lg),
        color = MaterialTheme.colorScheme.surfaceVariant,
    )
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
                start = DeckSpacing.sm,
                end = DeckSpacing.sm,
                top = DeckSpacing.lg,
                bottom = DeckSpacing.sm,
            ),
    )
}

@Composable
private fun SectionFooter(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .fillMaxWidth()
            .padding(
                start = DeckSpacing.sm,
                end = DeckSpacing.sm,
                top = DeckSpacing.sm,
            ),
    )
}
