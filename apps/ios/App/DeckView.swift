import DeckKit
import DeckUI
import SwiftUI
import UIKit

struct DeckView: View {
    let session: DeckSession?
    @State private var pages: [String: Int] = [:]
    // The last grid shown, so the deck opens in its shape before the computer sends the profile.
    @AppStorage("gridColumns") private var lastColumns = DeckSession.Grid.standard.columns
    @AppStorage("gridRows") private var lastRows = DeckSession.Grid.standard.rows

    private var grid: DeckSession.Grid {
        if let session, session.profile != nil { return session.grid }
        return DeckSession.Grid(columns: lastColumns, rows: lastRows)
    }

    var body: some View {
        let levels = session?.levels ?? []
        let top = levels.last
        ZStack {
            DeckPager(session: session, pages: top?.pages ?? [], grid: grid, hasBackKey: levels.count > 1, page: page(of: top?.id))
                .id(top?.id)
                .transition(.opacity)
        }
        .animation(.easeOut(duration: 0.15), value: top?.id)
        .onChange(of: grid, initial: true) { _, grid in
            lastColumns = grid.columns
            lastRows = grid.rows
            Orientation.lock(Orientation.mask(for: grid))
        }
        .onDisappear { Orientation.lock(.allButUpsideDown) }
        .onChange(of: levels.map(\.id)) { _, ids in
            pages = pages.filter { ids.contains($0.key) }
        }
        .overlay {
            if case .failed(let failure) = session?.state, failure == .tokenInvalid || failure == .incompatible {
                DeckFailure(failure: failure, name: session?.computer.name ?? "")
            }
        }
        .overlay(alignment: .bottomTrailing) {
            DeckMenu()
                .frame(width: DeckPager.barHeight, height: DeckPager.barHeight)
                .padding(.trailing, DeckSpacing.sm)
        }
        .background(DeckColor.deck)
        .statusBarHidden()
        .persistentSystemOverlays(.hidden)
        .onChange(of: session?.announcedProfile) { _, name in
            if let name { AccessibilityNotification.Announcement(String(localized: "\(name) Profile")).post() }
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
    static let barHeight: CGFloat = 48
    static let statusDelay = Duration.milliseconds(1500)

    let session: DeckSession?
    let pages: [DeckPage]
    let grid: DeckSession.Grid
    let hasBackKey: Bool
    @Binding var page: Int
    @State private var dragX: CGFloat = 0
    @State private var isPaging = false
    @State private var showsStatus = false
    @Environment(\.verticalSizeClass) private var verticalSizeClass

    private var count: Int { max(pages.count, 1) }
    private var current: Int { min(page, count - 1) }
    private var usesRail: Bool { verticalSizeClass == .compact }

    var body: some View {
        let stack = usesRail ? AnyLayout(HStackLayout(spacing: 0)) : AnyLayout(VStackLayout(spacing: 0))
        stack {
            GeometryReader { proxy in
                let width = proxy.size.width
                HStack(spacing: 0) {
                    ForEach(0..<count, id: \.self) { index in
                        grid(index < pages.count ? pages[index].buttons : [])
                            .frame(width: width, height: proxy.size.height)
                    }
                }
                .offset(x: -CGFloat(current) * width + dragX)
                .simultaneousGesture(pageDrag(width: width), isEnabled: count > 1)
            }
            .clipped()
            .environment(\.deckIsPaging, isPaging)
            .overlay { railNotice }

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
            .frame(width: usesRail ? Self.barHeight : nil, height: usesRail ? nil : Self.barHeight)
            .padding(.trailing, usesRail ? DeckSpacing.sm : 0)
            .animation(.easeInOut(duration: 0.2), value: noticeKey)
        }
        .background(DeckColor.deck)
        .task(id: statusText) {
            showsStatus = false
            guard statusText != nil else { return }
            try? await Task.sleep(for: Self.statusDelay)
            showsStatus = !Task.isCancelled
        }
    }

    private var statusText: String? {
        guard let session else { return nil }
        switch session.state {
        case .connecting where session.computer.name.isEmpty:
            return String(localized: "Connecting…")
        case .connecting:
            return String(localized: "Connecting to \(session.computer.name)…")
        case .reconnecting:
            return String(localized: "Reconnecting…")
        case .connected, .failed:
            return nil
        }
    }

    private var shownStatus: String? { showsStatus ? statusText : nil }
    private var hasNotice: Bool { shownStatus != nil || session?.announcedProfile != nil }
    private var noticeKey: [String?] { [shownStatus, session?.announcedProfile] }

    @ViewBuilder private var notice: some View {
        if let status = shownStatus {
            StatusLine(text: status)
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
                    .background(.black.opacity(0.85), in: .capsule)
                    .transition(.opacity)
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .allowsHitTesting(false)
        .animation(.easeInOut(duration: 0.2), value: noticeKey)
    }

    private func grid(_ buttons: [DeckButton]) -> some View {
        let cells = cells(for: buttons)
        return DeckGrid(columns: grid.columns, rows: grid.rows) {
            ForEach(0..<grid.cells, id: \.self) { index in
                if index == 0, hasBackKey {
                    if let session {
                        BackKey(session: session)
                    }
                } else if let button = cells[index] {
                    if let session {
                        KeyCell(button: button, session: session)
                    }
                } else {
                    DeckEmptyKey()
                }
            }
        }
        .padding(.horizontal, DeckSpacing.md)
        .padding(.top, DeckSpacing.md)
        .padding(.bottom, usesRail ? DeckSpacing.md : 0)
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
            .onChanged { value in
                guard isPaging || abs(value.translation.width) > abs(value.translation.height) else { return }
                isPaging = true
                var x = value.translation.width
                if (current == 0 && x > 0) || (current == count - 1 && x < 0) { x /= 3 }
                dragX = x
            }
            .onEnded { value in
                guard isPaging else { return }
                let predicted = value.predictedEndTranslation.width
                withAnimation(.snappy(duration: 0.3)) {
                    if predicted < -width / 3 { page = min(current + 1, count - 1) }
                    if predicted > width / 3 { page = max(current - 1, 0) }
                    dragX = 0
                }
                DispatchQueue.main.async { isPaging = false }
            }
    }
}

extension EnvironmentValues {
    @Entry var deckIsPaging: Bool = false
}

struct KeyCell: View {
    let button: DeckButton
    let session: DeckSession
    @Environment(\.deckIsPaging) private var isPaging

    var body: some View {
        DeckKey(
            button.title,
            icon: icon,
            background: button.hasBackgroundColor ? KeyColor(rgb: button.backgroundColor) : nil,
            isFolder: button.hasFolder,
            status: status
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
        case .failed(let message): .failed(message)
        }
    }
}

struct BackKey: View {
    let session: DeckSession
    @Environment(\.deckIsPaging) private var isPaging

    var body: some View {
        DeckKey(String(localized: "Back"), icon: .symbol("arrow.backward")) {
            if !isPaging { session.closeFolder() }
        }
        .disabled(session.state != .connected)
    }
}

struct StatusLine: View {
    let text: String

    var body: some View {
        HStack(spacing: DeckSpacing.sm) {
            ProgressView()
                .controlSize(.small)
            Text(text)
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
        .accessibilityElement(children: .combine)
    }
}

struct DeckFailure: View {
    let failure: DeckSession.Failure
    let name: String
    @Environment(AppModel.self) private var model

    var body: some View {
        Group {
            if failure == .tokenInvalid {
                ContentUnavailableView {
                    Label("Not Paired", systemImage: "link")
                } description: {
                    Text("This device was removed from \(name). Scan a new code to connect again.")
                } actions: {
                    Button("Pair Again") { model.sheet = .add }
                        .buttonStyle(.borderedProminent)
                }
            } else {
                ContentUnavailableView {
                    Label("Update Needed", systemImage: "arrow.down.circle")
                } description: {
                    Text("This version can't connect to \(name). Update OpenStreamDeck on both devices.")
                }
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

    var body: some View {
        Menu {
            Picker("Computer", selection: Binding(
                get: { model.currentID ?? "" },
                set: { model.select($0) }
            )) {
                ForEach(model.computers) { computer in
                    Text(computer.name).tag(computer.id)
                }
            }
            .pickerStyle(.inline)

            Button("Add Computer", systemImage: "plus") { model.sheet = .add }
            Button("Settings", systemImage: "gearshape") { model.sheet = .settings }
        } label: {
            Image(systemName: "gearshape")
                .font(.system(size: 17, weight: .medium))
                .foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .glassEffect(.regular.interactive(), in: .circle)
        }
        .accessibilityLabel("Menu")
    }
}
