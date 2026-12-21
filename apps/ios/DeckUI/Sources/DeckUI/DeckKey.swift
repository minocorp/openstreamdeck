import SwiftUI

public struct DeckKey: View {
    public enum Icon {
        case symbol(String)
        /// Sits on the key like a glyph.
        case image(Image)
        /// Covers the whole key, cut to its shape, like an app icon on the Home Screen.
        case cover(Image)
        case none
    }

    public enum Status: Equatable, Sendable {
        case idle
        case running
        case succeeded
        case failed(String?)
    }

    private let title: String
    private let icon: Icon
    private let background: KeyColor?
    private let isFolder: Bool
    private let status: Status
    private let action: () -> Void

    public init(
        _ title: String,
        icon: Icon = .none,
        background: KeyColor? = nil,
        isFolder: Bool = false,
        status: Status = .idle,
        action: @escaping () -> Void = {}
    ) {
        self.title = title
        self.icon = icon
        self.background = background
        self.isFolder = isFolder
        self.status = status
        self.action = action
    }

    public var body: some View {
        Button(action: action) {
            GeometryReader { proxy in
                KeyFace(
                    title: title,
                    icon: icon,
                    background: background,
                    isFolder: isFolder,
                    status: status,
                    side: min(proxy.size.width, proxy.size.height)
                )
                .frame(width: proxy.size.width, height: proxy.size.height)
            }
            .aspectRatio(1, contentMode: .fit)
        }
        .buttonStyle(KeyPressStyle())
        .sensoryFeedback(trigger: status) { _, newValue in
            switch newValue {
            case .succeeded: .success
            case .failed: .error
            case .idle, .running: nil
            }
        }
        .accessibilityShowsLargeContentViewer { largeContent }
        .accessibilityLabel(name)
        .accessibilityValue(status.accessibilityText)
        .accessibilityHint(isFolder ? Text("Opens folder", bundle: .module) : Text(verbatim: ""))
    }
}

public struct DeckEmptyKey: View {
    public init() {}

    public var body: some View {
        GeometryReader { proxy in
            let side = min(proxy.size.width, proxy.size.height)
            RoundedRectangle(cornerRadius: KeyFace.corner(side), style: .continuous)
                .fill(DeckColor.emptyKey)
                .frame(width: side, height: side)
                .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

extension DeckKey {
    private var name: String { title.isEmpty ? String(localized: "Button", bundle: .module) : title }

    @ViewBuilder private var largeContent: some View {
        switch icon {
        case .symbol(let symbol): Label(name, systemImage: symbol)
        case .image(let image), .cover(let image): Label { Text(name) } icon: { image.resizable().scaledToFit() }
        case .none: Text(name)
        }
    }
}

extension DeckKey.Status {
    var accessibilityText: String {
        switch self {
        case .idle: ""
        case .running: String(localized: "Running", bundle: .module)
        case .succeeded: String(localized: "Done", bundle: .module)
        case .failed(let message?): String(localized: "Failed, \(message)", bundle: .module)
        case .failed(nil): String(localized: "Failed", bundle: .module)
        }
    }
}

extension EnvironmentValues {
    @Entry var deckKeyIsPressed: Bool = false
}

struct KeyPressStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .environment(\.deckKeyIsPressed, configuration.isPressed)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.92 : 1)
            .animation(configuration.isPressed ? .easeOut(duration: 0.06) : .spring(response: 0.3, dampingFraction: 0.55), value: configuration.isPressed)
            .sensoryFeedback(.impact(weight: .medium), trigger: configuration.isPressed) { _, isPressed in
                isPressed
            }
    }
}

struct KeyFace: View {
    let title: String
    let icon: DeckKey.Icon
    let background: KeyColor?
    let isFolder: Bool
    let status: DeckKey.Status
    let side: CGFloat

    @Environment(\.deckKeyIsPressed) private var isPressed
    @Environment(\.isEnabled) private var isEnabled

    /// The corner of an app icon, so app icons and photos fit the key exactly.
    static func corner(_ side: CGFloat) -> CGFloat { (side * 0.2237).rounded() }

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Self.corner(side), style: .continuous) }
    private var pad: CGFloat { (side * 0.08).rounded() }
    private var titleSize: CGFloat { min(max(side * 0.1, Self.minimumText), 20) }
    static let minimumText: CGFloat = 11
    private var bigTitleSize: CGFloat { max(min(side * 0.17, 36), Self.minimumText) }

    private var isFailed: Bool {
        if case .failed = status { true } else { false }
    }
    private var isTextOnly: Bool {
        if case .none = icon { true } else { false }
    }
    private var cover: Image? {
        if case .cover(let image) = icon { image } else { nil }
    }
    private var caption: String? {
        if case .failed(let message) = status { return message ?? String(localized: "Failed", bundle: .module) }
        return title.isEmpty ? nil : title
    }
    private var iconBox: CGFloat { caption == nil ? side : side * 0.76 }
    private var glyphSize: CGFloat { min(side * (caption == nil ? 0.5 : 0.4), 76) }

    private var fill: Color {
        if isFailed { return KeyColor.failure.color }
        return background?.color ?? DeckColor.key
    }
    private var prefersDarkGlyph: Bool {
        !isFailed && cover == nil && background?.prefersDarkGlyph == true
    }
    private var onFill: Color { prefersDarkGlyph ? .black : .white }
    private var pressedTint: Color {
        if cover != nil { return .black.opacity(0.2) }
        return prefersDarkGlyph ? .black.opacity(0.16) : .white.opacity(0.14)
    }

    var body: some View {
        ZStack {
            if let cover {
                coverArt(cover)
            }
            center
                .frame(width: side, height: iconBox)
                .frame(maxHeight: .infinity, alignment: .top)
            bottom
            if isFolder {
                Image(systemName: "chevron.forward")
                    .font(.system(size: titleSize * 0.9, weight: .bold))
                    .foregroundStyle(onFill.opacity(0.85))
                    .shadow(color: .black.opacity(cover == nil ? 0 : 0.6), radius: 2, y: 1)
                    .padding(pad)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
            }
        }
        .frame(width: side, height: side)
        .background(fill, in: shape)
        .clipShape(shape)
        .overlay(shape.fill(isPressed ? pressedTint : .clear))
        .contentShape(shape)
        .opacity(isEnabled ? 1 : 0.35)
        .animation(.easeInOut(duration: 0.2), value: status)
        .animation(.easeInOut(duration: 0.25), value: isEnabled)
    }

    /// The picture under everything else, with a scrim that keeps the title readable and a veil while a press shows.
    private func coverArt(_ image: Image) -> some View {
        image
            .resizable()
            .scaledToFill()
            .frame(width: side, height: side)
            .overlay(alignment: .bottom) {
                if caption != nil {
                    LinearGradient(colors: [.black.opacity(0), .black.opacity(0.6)], startPoint: .top, endPoint: .bottom)
                        .frame(height: side * 0.55)
                }
            }
            .overlay {
                if isFailed {
                    KeyColor.failure.color.opacity(0.9)
                } else if status != .idle {
                    Color.black.opacity(0.55)
                }
            }
    }

    @ViewBuilder private var center: some View {
        switch status {
        case .idle:
            artwork.transition(.opacity)
        case .running:
            ProgressView()
                .tint(onFill)
                .controlSize(side >= 80 ? .large : .regular)
                .transition(.opacity)
        case .succeeded:
            Image(systemName: "checkmark")
                .font(.system(size: glyphSize, weight: .bold))
                .foregroundStyle(background == nil && cover == nil ? DeckColor.success : onFill)
                .transition(.opacity)
        case .failed:
            Image(systemName: "xmark")
                .font(.system(size: glyphSize, weight: .bold))
                .foregroundStyle(.white)
                .transition(.opacity)
        }
    }

    @ViewBuilder private var artwork: some View {
        switch icon {
        case .symbol(let name):
            Image(systemName: name)
                .font(.system(size: glyphSize, weight: .semibold))
                .foregroundStyle(onFill)
        case .image(let image):
            image
                .resizable()
                .scaledToFit()
                .frame(width: glyphSize * 1.6, height: glyphSize * 1.6)
        case .cover, .none:
            EmptyView()
        }
    }

    @ViewBuilder private var bottom: some View {
        if let caption {
            if isTextOnly, status == .idle {
                Text(caption)
                    .font(.system(size: bigTitleSize, weight: .bold))
                    .foregroundStyle(onFill)
                    .multilineTextAlignment(.center)
                    .lineLimit(3)
                    .minimumScaleFactor(Self.minimumText / bigTitleSize)
                    .padding(pad)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                Text(caption)
                    .font(.system(size: titleSize, weight: .semibold))
                    .foregroundStyle(onFill)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(Self.minimumText / titleSize)
                    .padding(.horizontal, (pad * 0.75).rounded())
                    .padding(.bottom, pad)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
            }
        }
    }
}
