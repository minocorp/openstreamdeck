package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.DeckSession
import ai.minocorp.openstreamdeck.ui.DeckColor
import ai.minocorp.openstreamdeck.ui.DeckEmptyKey
import ai.minocorp.openstreamdeck.ui.DeckGrid
import ai.minocorp.openstreamdeck.ui.DeckGridMetrics
import ai.minocorp.openstreamdeck.ui.DeckKey
import ai.minocorp.openstreamdeck.ui.DeckKeyIcon
import ai.minocorp.openstreamdeck.ui.DeckKeyRole
import ai.minocorp.openstreamdeck.ui.DeckKeyStatus
import ai.minocorp.openstreamdeck.ui.DeckSpacing
import ai.minocorp.openstreamdeck.ui.KeyColor
import ai.minocorp.openstreamdeck.ui.LocalDeckReduceMotion
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.displayCutoutPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowCircleDown
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.LinkOff
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.adaptive.currentWindowAdaptiveInfoV2
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.window.core.layout.WindowSizeClass
import deck.v1.Button as ProtoButton
import deck.v1.Page
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val BAR_HEIGHT = 48.dp
private const val STATUS_DELAY_MS = 1500L
private const val ANNOUNCEMENT_MS = 2000L

private data class DeckLevelState(
    val id: String?,
    val depth: Int,
    val pages: List<Page>,
)

@Composable
fun DeckScreen(
    model: AppModel,
    uiState: AppUiState,
    session: DeckSession?,
    snapshot: DeckSession.Snapshot?,
    images: Map<String, ImageBitmap>,
) {
    val reduceMotion = LocalDeckReduceMotion.current
    val windowSizeClass = currentWindowAdaptiveInfoV2().windowSizeClass
    val usesRail = !windowSizeClass.isHeightAtLeastBreakpoint(WindowSizeClass.HEIGHT_DP_MEDIUM_LOWER_BOUND)
    val isCompact = usesRail || !windowSizeClass.isWidthAtLeastBreakpoint(WindowSizeClass.WIDTH_DP_MEDIUM_LOWER_BOUND)

    val grid = if (snapshot?.profile != null) snapshot.grid else uiState.lastGrid
    val levels = snapshot?.levels.orEmpty()
    val top = levels.lastOrNull()
    val hasBackKey = levels.size > 1
    val pagesByLevel = remember { mutableStateMapOf<String, Int>() }

    LaunchedEffect(levels) {
        val activeIds = levels.map { it.id }.toSet()
        pagesByLevel.keys.retainAll(activeIds)
    }

    BackHandler(enabled = hasBackKey && uiState.overlay == AppOverlay.None) {
        session?.closeFolder()
    }

    val statusText = when (snapshot?.state) {
        DeckSession.State.Connecting -> {
            val computerName = session?.computer?.name?.trim().orEmpty()
            if (computerName.isEmpty()) stringResource(R.string.connecting_ellipsis)
            else stringResource(R.string.connecting_to_computer, computerName)
        }
        DeckSession.State.Reconnecting -> stringResource(R.string.reconnecting_ellipsis)
        DeckSession.State.Offline -> stringResource(R.string.no_network)
        DeckSession.State.Connected, is DeckSession.State.Failed, null -> null
    }
    val terminalFailure = (snapshot?.state as? DeckSession.State.Failed)?.failure
    val isOutOfReach = snapshot?.isOutOfReach == true &&
        (snapshot.state == DeckSession.State.Connecting || snapshot.state == DeckSession.State.Reconnecting)
    val computerName = session?.computer?.displayName.orEmpty()

    val isOffline = snapshot?.state == DeckSession.State.Offline
    var showsStatus by remember { mutableStateOf(false) }
    LaunchedEffect(statusText, isOffline) {
        showsStatus = false
        if (statusText == null) return@LaunchedEffect
        if (isOffline) {
            showsStatus = true
            return@LaunchedEffect
        }
        delay(STATUS_DELAY_MS)
        showsStatus = true
    }

    val shownStatus = if (showsStatus && !isOutOfReach) statusText else null
    val failureText = snapshot?.failureNotice?.let { notice ->
        val message = notice.failure.message()?.takeIf { it.isNotBlank() } ?: return@let null
        if (notice.title.isBlank()) message else "${notice.title} · $message"
    }
    val announcedProfile = snapshot?.announcedProfile

    val gridSpacing = DeckGridMetrics.spacing(grid.columns, grid.rows, compact = isCompact)
    val edgePadding = min(gridSpacing, DeckSpacing.md)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(DeckColor.deck)
            .displayCutoutPadding()
            .onPreviewKeyEvent { event ->
                if (hasBackKey && event.type == KeyEventType.KeyDown && event.key == Key.Escape) {
                    session?.closeFolder()
                    true
                } else {
                    false
                }
            },
    ) {
        AnimatedContent(
            targetState = DeckLevelState(
                id = top?.id,
                depth = levels.size,
                pages = top?.pages.orEmpty(),
            ),
            contentKey = { it.id },
            transitionSpec = {
                if (reduceMotion) {
                    fadeIn(tween(120)) togetherWith fadeOut(tween(120))
                } else {
                    val deeper = targetState.depth >= initialState.depth
                    val enterScale = if (deeper) 0.95f else 1.04f
                    val exitScale = if (deeper) 1.04f else 0.95f
                    (fadeIn(tween(220)) + scaleIn(tween(220), initialScale = enterScale)) togetherWith
                        (fadeOut(tween(180)) + scaleOut(tween(180), targetScale = exitScale))
                }
            },
            label = "deckLevelTransition",
        ) { target ->
            DeckPagerContent(
                session = session,
                snapshot = snapshot,
                pages = target.pages,
                grid = grid,
                gridSpacing = gridSpacing,
                edgePadding = edgePadding,
                hasBackKey = target.depth > 1,
                images = images,
                initialPage = target.id?.let { pagesByLevel[it] } ?: 0,
                onPageChanged = { page -> if (target.id != null) pagesByLevel[target.id] = page },
                usesRail = usesRail,
                shownStatus = shownStatus,
                isOffline = isOffline,
                failureText = failureText,
                announcedProfile = announcedProfile,
            )
        }

        val context = LocalContext.current
        when {
            !uiState.localNetworkAllowed -> DeckMessage(
                icon = Icons.Rounded.WifiOff,
                title = stringResource(R.string.local_network_needed),
                message = stringResource(R.string.local_network_description),
                action = stringResource(R.string.open_settings),
                onAction = context::openAppSettings,
            )
            terminalFailure == DeckSession.Failure.TokenInvalid -> DeckMessage(
                icon = Icons.Rounded.LinkOff,
                title = stringResource(R.string.not_paired),
                message = stringResource(R.string.not_paired_description, computerName),
                action = stringResource(R.string.pair_again),
                onAction = model::openAddComputer,
            )
            terminalFailure == DeckSession.Failure.Incompatible -> DeckMessage(
                icon = Icons.Rounded.ArrowCircleDown,
                title = stringResource(R.string.update_needed),
                message = stringResource(R.string.update_needed_description, computerName),
                action = stringResource(R.string.try_again),
                onAction = model::reconnect,
            )
        }

        AnimatedVisibility(
            visible = isOutOfReach,
            enter = fadeIn(tween(250)),
            exit = fadeOut(tween(250)),
            modifier = Modifier
                .align(Alignment.BottomCenter)
                // Clear of the menu button, which sits in the corner.
                .padding(
                    start = DeckSpacing.lg,
                    end = if (usesRail) BAR_HEIGHT + DeckSpacing.lg else DeckSpacing.lg,
                    bottom = if (usesRail) DeckSpacing.xs else BAR_HEIGHT + DeckSpacing.sm,
                ),
        ) {
            OutOfReachBanner(name = computerName, onPairAgain = model::openAddComputer)
        }

        ReconnectAnnouncement(snapshot?.state)

        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = DeckSpacing.sm, bottom = DeckSpacing.xs)
                .size(BAR_HEIGHT),
            contentAlignment = Alignment.Center,
        ) {
            DeckMenuButton(
                model = model,
                uiState = uiState,
                snapshot = snapshot,
            )
        }
    }
}

@Composable
private fun DeckPagerContent(
    session: DeckSession?,
    snapshot: DeckSession.Snapshot?,
    pages: List<Page>,
    grid: DeckSession.Grid,
    gridSpacing: Dp,
    edgePadding: Dp,
    hasBackKey: Boolean,
    images: Map<String, ImageBitmap>,
    initialPage: Int,
    onPageChanged: (Int) -> Unit,
    usesRail: Boolean,
    shownStatus: String?,
    isOffline: Boolean,
    failureText: String?,
    announcedProfile: String?,
) {
    val pageCount = pages.size.coerceAtLeast(1)
    val clampedInitial = initialPage.coerceIn(0, pageCount - 1)
    val pagerState = rememberPagerState(initialPage = clampedInitial, pageCount = { pageCount })
    val coroutineScope = rememberCoroutineScope()

    LaunchedEffect(pagerState.currentPage) {
        onPageChanged(pagerState.currentPage)
    }

    val hasNotice = shownStatus != null || failureText != null || announcedProfile != null

    val pagerArea: @Composable (Modifier) -> Unit = { modifier ->
        Box(modifier = modifier) {
            HorizontalPager(
                state = pagerState,
                modifier = Modifier.fillMaxSize(),
            ) { pageIndex ->
                val buttons = if (pageIndex < pages.size) pages[pageIndex].buttons else emptyList()
                DeckPageGrid(
                    buttons = buttons,
                    grid = grid,
                    gridSpacing = gridSpacing,
                    edgePadding = edgePadding,
                    hasBackKey = hasBackKey,
                    session = session,
                    snapshot = snapshot,
                    images = images,
                    usesRail = usesRail,
                )
            }

            if (usesRail) {
                AnimatedVisibility(
                    visible = hasNotice,
                    enter = fadeIn(tween(200)),
                    exit = fadeOut(tween(200)),
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = DeckSpacing.sm),
                ) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(50))
                            .background(Color(0xD918181C))
                            .border(0.75.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(50))
                            .padding(horizontal = DeckSpacing.lg, vertical = DeckSpacing.sm),
                    ) {
                        DeckNotice(
                            shownStatus = shownStatus,
                            isOffline = isOffline,
                            failureText = failureText,
                            announcedProfile = announcedProfile,
                        )
                    }
                }
            }
        }
    }

    val indicatorBar: @Composable () -> Unit = {
        Box(
            modifier = if (usesRail) {
                Modifier
                    .padding(end = DeckSpacing.sm)
                    .width(BAR_HEIGHT)
                    .fillMaxHeight()
                    .padding(vertical = BAR_HEIGHT)
            } else {
                Modifier
                    .fillMaxWidth()
                    .height(BAR_HEIGHT)
                    .padding(horizontal = BAR_HEIGHT)
            },
            contentAlignment = Alignment.Center,
        ) {
            when {
                hasNotice && !usesRail -> {
                    DeckNotice(
                        shownStatus = shownStatus,
                        isOffline = isOffline,
                        failureText = failureText,
                        announcedProfile = announcedProfile,
                    )
                }
                pageCount > 1 -> {
                    PageDots(
                        count = pageCount,
                        current = pagerState.currentPage,
                        vertical = usesRail,
                        onSelect = { target ->
                            coroutineScope.launch { pagerState.animateScrollToPage(target) }
                        },
                    )
                }
            }
        }
    }

    // The bar is there even with a single page: it also holds the menu button, which would otherwise sit on a key.
    if (usesRail) {
        Row(modifier = Modifier.fillMaxSize()) {
            pagerArea(Modifier.weight(1f).fillMaxHeight())
            indicatorBar()
        }
    } else {
        Column(modifier = Modifier.fillMaxSize()) {
            pagerArea(Modifier.weight(1f).fillMaxWidth())
            indicatorBar()
        }
    }
}

@Composable
private fun DeckPageGrid(
    buttons: List<ProtoButton>,
    grid: DeckSession.Grid,
    gridSpacing: Dp,
    edgePadding: Dp,
    hasBackKey: Boolean,
    session: DeckSession?,
    snapshot: DeckSession.Snapshot?,
    images: Map<String, ImageBitmap>,
    usesRail: Boolean,
) {
    val cells = remember(buttons, grid, hasBackKey) {
        val array = arrayOfNulls<ProtoButton>(grid.cells)
        val minSlot = if (hasBackKey) 1 else 0
        for (button in buttons) {
            if (button.slot in minSlot until grid.cells) {
                array[button.slot] = button
            }
        }
        array
    }

    val isConnected = snapshot?.state == DeckSession.State.Connected

    DeckGrid(
        columns = grid.columns,
        rows = grid.rows,
        spacing = gridSpacing,
        modifier = Modifier
            .fillMaxSize()
            .padding(
                start = edgePadding,
                end = edgePadding,
                top = edgePadding,
                bottom = if (usesRail) edgePadding else 0.dp,
            ),
    ) {
        for (index in 0 until grid.cells) {
            when {
                index == 0 && hasBackKey -> {
                    DeckKey(
                        title = stringResource(R.string.back),
                        icon = DeckKeyIcon.Vector(Icons.AutoMirrored.Rounded.ArrowBack),
                        role = DeckKeyRole.Navigation,
                        enabled = isConnected,
                        onClick = { session?.closeFolder() },
                    )
                }
                cells[index] != null -> {
                    val button = cells[index]!!
                    val bitmap = images[button.image_id]
                    val icon = when {
                        bitmap == null -> DeckKeyIcon.None
                        button.image_fills -> DeckKeyIcon.Cover(bitmap)
                        else -> DeckKeyIcon.Glyph(bitmap)
                    }
                    val status = when (val s = snapshot?.statuses?.get(button.id)) {
                        null -> DeckKeyStatus.Idle
                        DeckSession.PressStatus.Running -> DeckKeyStatus.Running
                        DeckSession.PressStatus.Succeeded -> DeckKeyStatus.Succeeded
                        is DeckSession.PressStatus.Failed -> DeckKeyStatus.Failed(s.failure.message())
                    }
                    DeckKey(
                        title = button.title,
                        untitledName = stringResource(
                            R.string.untitled_key,
                            index / grid.columns + 1,
                            index % grid.columns + 1,
                        ),
                        icon = icon,
                        background = button.background_color?.let { KeyColor.of(it) },
                        isFolder = button.folder != null,
                        status = status,
                        enabled = isConnected,
                        onClick = {
                            if (button.folder != null) {
                                session?.openFolder(button.id)
                            } else {
                                session?.press(button.id)
                            }
                        },
                    )
                }
                else -> DeckEmptyKey()
            }
        }
    }
}

@Composable
private fun DeckNotice(
    shownStatus: String?,
    isOffline: Boolean,
    failureText: String?,
    announcedProfile: String?,
) {
    when {
        failureText != null -> {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DeckSpacing.sm),
                modifier = Modifier.semantics(mergeDescendants = true) {
                    liveRegion = LiveRegionMode.Polite
                },
            ) {
                Box(
                    modifier = Modifier
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(DeckColor.failure),
                )
                Text(
                    text = failureText,
                    style = MaterialTheme.typography.bodySmall,
                    fontWeight = FontWeight.Medium,
                    color = Color.White,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        shownStatus != null -> {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DeckSpacing.sm),
                modifier = Modifier.semantics(mergeDescendants = true) {
                    if (isOffline) liveRegion = LiveRegionMode.Polite
                },
            ) {
                if (isOffline) {
                    Icon(
                        imageVector = Icons.Rounded.WifiOff,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(14.dp),
                    )
                } else {
                    CircularProgressIndicator(
                        modifier = Modifier.size(14.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(
                    text = shownStatus,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        announcedProfile != null -> {
            Text(
                text = stringResource(R.string.profile_announced, announcedProfile),
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
    }
}

@Composable
private fun PageDots(
    count: Int,
    current: Int,
    vertical: Boolean,
    onSelect: (Int) -> Unit,
) {
    val content: @Composable () -> Unit = {
        for (i in 0 until count) {
            val isCurrent = i == current
            val label = stringResource(R.string.page_indicator, i + 1, count)
            Box(
                modifier = Modifier
                    .size(24.dp)
                    .clip(CircleShape)
                    .clickable(
                        role = Role.Tab,
                        onClick = { onSelect(i) },
                    )
                    .semantics {
                        contentDescription = label
                        selected = isCurrent
                    },
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    modifier = Modifier
                        .size(if (isCurrent) 8.dp else 7.dp)
                        .clip(CircleShape)
                        .background(
                            if (isCurrent) Color.White else Color.White.copy(alpha = 0.28f),
                        ),
                )
            }
        }
    }

    if (vertical) {
        Column(
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            content()
        }
    } else {
        Row(
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            content()
        }
    }
}

@Composable
private fun DeckMenuButton(
    model: AppModel,
    uiState: AppUiState,
    snapshot: DeckSession.Snapshot?,
) {
    var expanded by remember { mutableStateOf(false) }
    val canReconnect = uiState.current != null && snapshot?.state != DeckSession.State.Connected

    Box {
        IconButton(
            onClick = { expanded = true },
            modifier = Modifier
                .size(44.dp)
                .clip(CircleShape)
                .background(Color(0xCC1C1C1E))
                .border(0.75.dp, Color.White.copy(alpha = 0.14f), CircleShape),
        ) {
            Icon(
                imageVector = Icons.Rounded.Settings,
                contentDescription = stringResource(R.string.menu),
                tint = Color.White,
                modifier = Modifier.size(20.dp),
            )
        }

        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
        ) {
            for (computer in uiState.computers) {
                val selected = computer.id == uiState.currentId
                DropdownMenuItem(
                    text = {
                        Text(
                            text = computer.displayName,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    },
                    trailingIcon = if (selected) {
                        { Icon(Icons.Rounded.Check, contentDescription = null) }
                    } else null,
                    onClick = {
                        expanded = false
                        model.select(computer.id)
                    },
                )
            }
            if (uiState.computers.isNotEmpty()) {
                HorizontalDivider()
            }
            if (canReconnect) {
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.reconnect)) },
                    leadingIcon = { Icon(Icons.Rounded.Refresh, contentDescription = null) },
                    onClick = {
                        expanded = false
                        model.reconnect()
                    },
                )
            }
            DropdownMenuItem(
                text = { Text(stringResource(R.string.add_computer)) },
                leadingIcon = { Icon(Icons.Rounded.Add, contentDescription = null) },
                onClick = {
                    expanded = false
                    model.openAddComputer()
                },
            )
            DropdownMenuItem(
                text = { Text(stringResource(R.string.settings)) },
                leadingIcon = { Icon(Icons.Rounded.Settings, contentDescription = null) },
                onClick = {
                    expanded = false
                    model.openSettings()
                },
            )
        }
    }
}

@Composable
private fun DeckSession.PressFailure.message(): String? = when (this) {
    is DeckSession.PressFailure.Reported -> message
    DeckSession.PressFailure.Unconfirmed -> stringResource(R.string.press_not_confirmed)
}

@Composable
private fun DeckMessage(
    icon: ImageVector,
    title: String,
    message: String,
    action: String,
    onAction: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeckColor.deck)
            .verticalScroll(rememberScrollState())
            .padding(DeckSpacing.xl),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(48.dp),
        )
        Spacer(modifier = Modifier.height(DeckSpacing.lg))
        Text(
            text = title,
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.SemiBold,
            color = Color.White,
            textAlign = TextAlign.Center,
        )
        Spacer(modifier = Modifier.height(DeckSpacing.sm))
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(max = 340.dp),
        )
        Spacer(modifier = Modifier.height(DeckSpacing.xl))
        Button(
            onClick = onAction,
            shape = CircleShape,
            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 12.dp),
        ) {
            Text(action)
        }
    }
}

@Composable
private fun OutOfReachBanner(name: String, onPairAgain: () -> Unit) {
    val shape = RoundedCornerShape(24.dp)
    FlowRow(
        modifier = Modifier
            .clip(shape)
            .background(Color(0xF21C1C1E))
            .border(0.75.dp, Color.White.copy(alpha = 0.14f), shape)
            .padding(horizontal = DeckSpacing.lg, vertical = DeckSpacing.md),
        horizontalArrangement = Arrangement.spacedBy(DeckSpacing.lg, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(DeckSpacing.sm),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }) {
            Text(
                text = stringResource(R.string.cant_reach, name),
                style = MaterialTheme.typography.titleSmall,
                color = Color.White,
            )
            Text(
                text = stringResource(R.string.cant_reach_description),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Button(onClick = onPairAgain, shape = CircleShape) {
            Text(stringResource(R.string.pair_again))
        }
    }
}

/** Says "Connected" to a screen reader when a lost connection comes back, which the screen shows only by colour. */
@Composable
private fun ReconnectAnnouncement(state: DeckSession.State?) {
    var lost by remember { mutableStateOf(false) }
    var announcing by remember { mutableStateOf(false) }
    LaunchedEffect(state) {
        announcing = lost && state == DeckSession.State.Connected
        lost = state == DeckSession.State.Reconnecting || (lost && state != DeckSession.State.Connected)
        if (announcing) {
            delay(ANNOUNCEMENT_MS)
            announcing = false
        }
    }
    if (announcing) {
        val label = stringResource(R.string.connected)
        Box(
            modifier = Modifier
                .size(1.dp)
                .semantics {
                    liveRegion = LiveRegionMode.Polite
                    contentDescription = label
                },
        )
    }
}
