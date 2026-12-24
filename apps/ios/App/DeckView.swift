import DeckKit
import DeckUI
import SwiftUI
import UIKit

struct DeckView: View {
    let session: DeckSession?
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pages: [String: Int] = [:]
    @State private var navigatingDeeper = true
    @AppStorage("gridColumns") private var lastColumns = DeckSession.Grid.standard.columns
    @AppStorage("gridRows") private var lastRows = DeckSession.Grid.standard.rows

    private var grid: DeckSession.Grid {
        if let session, session.profile != nil { return session.grid }
        return DeckSession.Grid(columns: lastColumns, rows: lastRows)
    }

    private var desiredOrientation: UIInterfaceOrientationMask {
        model.sheet == nil ? Orientation.mask(for: grid) : .allButUpsideDown
    }

    private var isOutOfReach: Bool { session?.isOutOfReach == true && session?.state != .offline }

    private var levelTransition: AnyTransition {
        guard !reduceMotion else { return .opacity }
        let insertionScale: CGFloat = navigatingDeeper ? 0.95 : 1.04
        let removalScale: CGFloat = navigatingDeeper ? 1.04 : 0.95
        return .asymmetric(
            insertion: .scale(scale: insertionScale).combined(with: .opacity),
            removal: .scale(scale: removalScale).combined(with: .opacity)
        )
    }

    var body: some View {
        let levels = session?.levels ?? []
        let top = levels.last
        ZStack {
            DeckPager(
                session: session,
                pages: top?.pages ?? [],
                grid: grid,
                hasBackKey: levels.count > 1,
                page: page(of: top?.id)
            )
            .id(top?.id)
            .transition(levelTransition)
        }
        .animation(reduceMotion ? .easeOut(duration: 0.12) : .snappy(duration: 0.22), value: top?.id)
        .onChange(of: levels.count) { oldCount, newCount in
            navigatingDeeper = newCount >= oldCount
        }
        .onChange(of: grid, initial: true) { _, grid in
            lastColumns = grid.columns
            lastRows = grid.rows
            Orientation.lock(desiredOrientation)
        }
        .onChange(of: model.sheet) { _, _ in
            Orientation.lock(desiredOrientation)
        }
        .onDisappear { Orientation.lock(.allButUpsideDown) }
        .onChange(of: levels.map(\.id)) { _, ids in
            pages = pages.filter { ids.contains($0.key) }
        }
        .overlay {
            if case .failed(let failure) = session?.state,
               failure == .tokenInvalid || failure == .incompatible || failure == .localNetworkDenied
            {
                DeckFailure(failure: failure, name: session?.computer.displayName ?? "")
            }
        }
        .overlay(alignment: .bottom) {
            if let session, isOutOfReach {
                OutOfReachBanner(name: session.computer.displayName)
                    .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: isOutOfReach)
        .overlay(alignment: .bottomTrailing) {
            DeckMenu()
                .frame(width: DeckPager.barHeight, height: DeckPager.barHeight)
                .padding(.trailing, DeckSpacing.sm)
                .padding(.bottom, DeckSpacing.xs)
        }
        .background {
            if levels.count > 1 {
                Button("") { session?.closeFolder() }
                    .keyboardShortcut(.escape, modifiers: [])
                    .opacity(0)
                    .accessibilityHidden(true)
            }
        }
        .background(DeckColor.deck)
        .statusBarHidden()
        .persistentSystemOverlays(.hidden)
        .defersSystemGestures(on: .bottom)
        .onChange(of: session?.announcedProfile) { _, name in
            if let name { AccessibilityNotification.Announcement(String(localized: "\(name) Profile")).post() }
        }
        .onChange(of: isOutOfReach) { _, outOfReach in
            if outOfReach, let session {
                AccessibilityNotification.Announcement(String(localized: "Can't reach \(session.computer.displayName)")).post()
            }
        }
        .onChange(of: session?.state) { previous, current in
            if previous == .reconnecting && current == .connected {
                AccessibilityNotification.Announcement(String(localized: "Connected")).post()
            } else if current == .offline {
                AccessibilityNotification.Announcement(String(localized: "No Network")).post()
            }
        }
    }

    private func page(of level: String?) -> Binding<Int> {
        Binding(
            get: { level.flatMap { pages[$0] } ?? 0 },
            set: { page in if let level { pages[level] = page } }
        )
    }
}

struct DeckPager: View {
    private enum DragState: Equatable {
        case inactive
        case dragging(CGFloat)

        var offset: CGFloat {
            if case .dragging(let x) = self { x } else { 0 }
        }

        var isDragging: Bool {
            if case .dragging = self { true } else { false }
        }
    }

    static let barHeight: CGFloat = 48
    static let statusDelay = Duration.milliseconds(1500)

    let session: DeckSession?
    let pages: [DeckPage]
    let grid: DeckSession.Grid
    let hasBackKey: Bool
    @Binding var page: Int

    @GestureState private var dragState: DragState = .inactive
    @State private var showsStatus = false
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    private var count: Int { max(pages.count, 1) }
    private var current: Int { min(max(page, 0), count - 1) }
    private var usesRail: Bool { verticalSizeClass == .compact }
    private var isCompact: Bool { verticalSizeClass == .compact || horizontalSizeClass == .compact }
    private var gridSpacing: CGFloat { DeckGridMetrics.spacing(columns: grid.columns, rows: grid.rows, compact: isCompact) }
    private var edgePadding: CGFloat { min(gridSpacing, DeckSpacing.md) }

    var body: some View {
        let stack = usesRail ? AnyLayout(HStackLayout(spacing: 0)) : AnyLayout(VStackLayout(spacing: 0))
        stack {
            GeometryReader { proxy in
                let width = proxy.size.width
                HStack(spacing: 0) {
                    ForEach(0..<count, id: \.self) { index in
                        // Clipping hides the other pages but does not stop them from taking touches.
                        gridView(index < pages.count ? pages[index].buttons : [])
                            .frame(width: width, height: proxy.size.height)
                            .allowsHitTesting(index == current)
                            .accessibilityHidden(index != current)
                    }
                }
                .offset(x: -CGFloat(current) * width + dragState.offset)
                .simultaneousGesture(pageDrag(width: width), isEnabled: count > 1)
            }
            .clipped()
            .environment(\.deckIsPaging, dragState.isDragging)
            .overlay(alignment: .bottom) { railNotice }

            // Also holds the menu button, which would otherwise sit on a key.
            ZStack {
                if hasNotice && !usesRail {
                    notice
                        .transition(.opacity)
                } else if count > 1 {
                    PageControl(
                        count: count,
                        current: Binding(
                            get: { current },
                            set: { newValue in withAnimation(.snappy) { page = newValue } }
                        ),
                        direction: usesRail ? .topToBottom : .leftToRight
                    )
                    .transition(.asymmetric(
                        insertion: .opacity.animation(.easeOut(duration: 0.2).delay(0.25)),
                        removal: .opacity.animation(.easeIn(duration: 0.1))
                    ))
                }
            }
            .lineLimit(1)
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .padding(usesRail ? .vertical : .horizontal, Self.barHeight)
            .frame(maxWidth: usesRail ? Self.barHeight : .infinity, maxHeight: usesRail ? .infinity : Self.barHeight)
            .padding(.trailing, usesRail ? DeckSpacing.sm : 0)
            .animation(.easeInOut(duration: 0.2), value: noticeKey)
        }
        .background(DeckColor.deck)
        .onChange(of: count) { _, newCount in
            if page >= newCount { page = max(0, newCount - 1) }
        }
        .task(id: statusText) {
            showsStatus = false
            guard let statusText else { return }
            if session?.state == .offline {
                showsStatus = true
                return
            }
            try? await Task.sleep(for: Self.statusDelay)
            showsStatus = !Task.isCancelled
        }
    }

    private var statusText: String? {
        guard let session else { return nil }
        switch session.state {
        case .connecting where session.computer.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty:
            return String(localized: "Connecting…")
        case .connecting:
            return String(localized: "Connecting to \(session.computer.displayName)…")
        case .reconnecting:
            return String(localized: "Reconnecting…")
        case .offline:
            return String(localized: "No Network")
        case .connected, .failed:
            return nil
        }
    }

    private var shownStatus: String? {
        guard showsStatus else { return nil }
        if session?.isOutOfReach == true && session?.state != .offline { return nil }
        return statusText
    }

    private var failureText: String? {
        guard let notice = session?.failureNotice, let message = notice.failure.message, !message.isEmpty else { return nil }
        if notice.title.isEmpty { return message }
        return "\(notice.title) · \(message)"
    }

    private var hasNotice: Bool { shownStatus != nil || failureText != nil || session?.announcedProfile != nil }
    private var noticeKey: [String?] { [shownStatus, failureText, session?.announcedProfile] }

    @ViewBuilder private var notice: some View {
        if let failureText {
            HStack(spacing: DeckSpacing.xs) {
                Circle()
                    .fill(DeckColor.failure)
                    .frame(width: 7, height: 7)
                Text(failureText)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(.primary)
            }
            .accessibilityElement(children: .combine)
        } else if let status = shownStatus {
            StatusLine(text: status, showsSpinner: session?.state != .offline)
        } else if let profile = session?.announcedProfile {
            Text("\(profile) Profile")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.secondary)
        }
    }

    private var railNotice: some View {
        ZStack {
            if usesRail && hasNotice {
                notice
                    .lineLimit(1)
                    .padding(.horizontal, DeckSpacing.lg)
                    .padding(.vertical, DeckSpacing.sm)
                    .deckGlass(in: Capsule())
                    .transition(.opacity)
            }
        }
        .padding(.bottom, DeckSpacing.xs)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .allowsHitTesting(false)
        .animation(.easeInOut(duration: 0.2), value: noticeKey)
    }

    private func gridView(_ buttons: [DeckButton]) -> some View {
        let cells = cells(for: buttons)
        return DeckGrid(columns: grid.columns, rows: grid.rows, spacing: gridSpacing) {
            ForEach(0..<grid.cells, id: \.self) { index in
                if index == 0, hasBackKey {
                    if let session {
                        BackKey(session: session)
                    }
                } else if let button = cells[index] {
                    if let session {
                        KeyCell(button: button, row: index / grid.columns + 1, column: index % grid.columns + 1, session: session)
                    }
                } else {
                    DeckEmptyKey()
                }
            }
        }
        .padding(.horizontal, edgePadding)
        .padding(.top, edgePadding)
        .padding(.bottom, usesRail ? edgePadding : 0)
    }

    private func cells(for buttons: [DeckButton]) -> [DeckButton?] {
        var cells = [DeckButton?](repeating: nil, count: grid.cells)
        for button in buttons {
            let slot = Int(button.slot)
            if slot >= (hasBackKey ? 1 : 0), slot < grid.cells {
                cells[slot] = button
            }
        }
        return cells
    }

    private func pageDrag(width: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 12)
            .updating($dragState) { value, state, _ in
                guard state.isDragging || abs(value.translation.width) > abs(value.translation.height) else { return }
                var x = value.translation.width
                if (current == 0 && x > 0) || (current == count - 1 && x < 0) { x /= 3 }
                state = .dragging(x)
            }
            .onEnded { value in
                guard abs(value.translation.width) > abs(value.translation.height) else { return }
                let predicted = value.predictedEndTranslation.width
                withAnimation(.snappy(duration: 0.3)) {
                    if predicted < -width / 3 { page = min(current + 1, count - 1) }
                    if predicted > width / 3 { page = max(current - 1, 0) }
                }
            }
    }
}

extension EnvironmentValues {
    @Entry var deckIsPaging: Bool = false
}

extension DeckSession.PressFailure {
    var message: String? {
        switch self {
        case .reported(let message): message
        case .unconfirmed: String(localized: "Not confirmed")
        }
    }
}

struct KeyCell: View {
    let button: DeckButton
    let row: Int
    let column: Int
    let session: DeckSession
    @Environment(\.deckIsPaging) private var isPaging

    var body: some View {
        DeckKey(
            button.title,
            icon: icon,
            background: button.hasBackgroundColor ? KeyColor(rgb: button.backgroundColor) : nil,
            isFolder: button.hasFolder,
            status: status,
            untitledName: String(localized: "Button, row \(row), column \(column)")
        ) {
            guard !isPaging else { return }
            if button.hasFolder {
                session.openFolder(button.id)
            } else {
                session.press(button.id)
            }
        }
        .disabled(session.state != .connected)
    }

    private var icon: DeckKey.Icon {
        guard let image = session.images[button.imageID].map({ Image(decorative: $0, scale: 1) }) else { return .none }
        return button.imageFills ? .cover(image) : .image(image)
    }

    private var status: DeckKey.Status {
        switch session.statuses[button.id] {
        case nil: .idle
        case .running: .running
        case .succeeded: .succeeded
        case .failed(let failure): .failed(failure.message)
        }
    }
}

struct BackKey: View {
    let session: DeckSession
    @Environment(\.deckIsPaging) private var isPaging

    var body: some View {
        DeckKey(String(localized: "Back"), icon: .symbol("arrow.backward"), role: .navigation) {
            if !isPaging { session.closeFolder() }
        }
        .disabled(session.state != .connected)
    }
}

struct StatusLine: View {
    let text: String
    var showsSpinner = true

    var body: some View {
        HStack(spacing: DeckSpacing.sm) {
            if showsSpinner {
                ProgressView()
                    .controlSize(.small)
            } else {
                Image(systemName: "wifi.slash")
                    .font(.caption.weight(.semibold))
            }
            Text(text)
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
        .accessibilityElement(children: .combine)
    }
}

struct OutOfReachBanner: View {
    let name: String
    @Environment(AppModel.self) private var model
    @Environment(\.verticalSizeClass) private var verticalSizeClass

    private var isShort: Bool { verticalSizeClass == .compact }

    var body: some View {
        // A short screen has its room beside the text, not below it.
        let layout = isShort
            ? AnyLayout(HStackLayout(spacing: DeckSpacing.lg))
            : AnyLayout(VStackLayout(spacing: DeckSpacing.sm))
        layout {
            text
            Button("Pair Again") { model.sheet = .add }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
        }
        .padding(.horizontal, DeckSpacing.lg)
        .padding(.vertical, DeckSpacing.md)
        .deckGlass(in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        // A short screen has no room for larger text below the top row of keys.
        .dynamicTypeSize(...(isShort ? DynamicTypeSize.xLarge : .accessibility2))
        .padding(.horizontal, DeckSpacing.lg)
        .padding(.bottom, isShort ? DeckSpacing.xs : DeckPager.barHeight + DeckSpacing.sm)
        .padding(.trailing, isShort ? DeckPager.barHeight : 0)
    }

    private var text: some View {
        VStack(alignment: isShort ? .leading : .center, spacing: 2) {
            Text("Can't reach \(name)")
                .font(.subheadline.weight(.semibold))
            Text("Check that it's awake and on the same network")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
        .multilineTextAlignment(isShort ? .leading : .center)
        .accessibilityElement(children: .combine)
    }
}

struct DeckFailure: View {
    let failure: DeckSession.Failure
    let name: String
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL

    var body: some View {
        Group {
            switch failure {
            case .tokenInvalid:
                ContentUnavailableView {
                    Label("Not Paired", systemImage: "link")
                } description: {
                    Text("This device was removed from \(name). Scan a new code to connect again.")
                } actions: {
                    Button("Pair Again") { model.sheet = .add }
                        .buttonStyle(.borderedProminent)
                        .buttonBorderShape(.capsule)
                }
            case .incompatible:
                ContentUnavailableView {
                    Label("Update Needed", systemImage: "arrow.down.circle")
                } description: {
                    Text("This version can't connect to \(name). Update OpenStreamDeck on both devices.")
                } actions: {
                    Button("Try Again") { model.reconnect() }
                        .buttonStyle(.borderedProminent)
                        .buttonBorderShape(.capsule)
                }
            case .localNetworkDenied:
                ContentUnavailableView {
                    Label("Local Network Access Needed", systemImage: "wifi.exclamationmark")
                } description: {
                    Text("Allow local network access in Settings to connect to computers on your network.")
                } actions: {
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                    .buttonStyle(.borderedProminent)
                    .buttonBorderShape(.capsule)

                    Button("Try Again") { model.reconnect() }
                        .buttonStyle(.bordered)
                        .buttonBorderShape(.capsule)
                }
            case .unreachable, .pairingCodeInvalid:
                EmptyView()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(DeckColor.deck)
    }
}

struct PageControl: UIViewRepresentable {
    let count: Int
    @Binding var current: Int
    let direction: UIPageControl.Direction

    func makeUIView(context: Context) -> UIPageControl {
        let control = UIPageControl()
        control.currentPageIndicatorTintColor = .label
        control.pageIndicatorTintColor = .tertiaryLabel
        control.addTarget(context.coordinator, action: #selector(Coordinator.changed(_:)), for: .valueChanged)
        return control
    }

    func updateUIView(_ control: UIPageControl, context: Context) {
        context.coordinator.current = $current
        control.direction = direction
        control.numberOfPages = count
        control.currentPage = current
    }

    func makeCoordinator() -> Coordinator { Coordinator(current: $current) }

    @MainActor
    final class Coordinator: NSObject {
        var current: Binding<Int>

        init(current: Binding<Int>) {
            self.current = current
        }

        @objc func changed(_ sender: UIPageControl) {
            withAnimation { current.wrappedValue = sender.currentPage }
        }
    }
}

struct DeckMenu: View {
    @Environment(AppModel.self) private var model

    private var canReconnect: Bool {
        guard let state = model.session?.state else { return model.current != nil }
        return state != .connected
    }

    var body: some View {
        Menu {
            if !model.computers.isEmpty {
                Picker("Computer", selection: Binding(
                    get: { model.currentID ?? "" },
                    set: { model.select($0) }
                )) {
                    ForEach(model.computers) { computer in
                        Text(computer.displayName).tag(computer.id)
                    }
                }
                .pickerStyle(.inline)
            }

            if canReconnect {
                Button("Reconnect", systemImage: "arrow.clockwise") { model.reconnect() }
            }

            Button("Add Computer", systemImage: "plus") { model.sheet = .add }
            Button("Settings", systemImage: "gearshape") { model.sheet = .settings }
        } label: {
            Image(systemName: "gearshape")
                .font(.system(size: 17, weight: .medium))
                .foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .deckGlass(in: Circle(), interactive: true)
        }
        .accessibilityLabel("Menu")
    }
}
