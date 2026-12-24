import SwiftUI
import UIKit

public struct DeckKey: View {
    public enum Icon {
        case symbol(String)
        case image(Image)
        case cover(Image)
        case none
    }

    public enum Role: Equatable, Sendable {
        case action
        case navigation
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
    private let role: Role
    private let status: Status
    private let untitledName: String
    private let action: () -> Void

    @Environment(\.deckHapticsEnabled) private var hapticsEnabled

    public init(
        _ title: String,
        icon: Icon = .none,
        background: KeyColor? = nil,
        isFolder: Bool = false,
        role: Role = .action,
        status: Status = .idle,
        untitledName: String = "",
        action: @escaping () -> Void = {}
    ) {
        self.title = title
        self.icon = icon
        self.background = background
        self.isFolder = isFolder
        self.role = role
        self.status = status
        self.untitledName = untitledName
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
                    role: role,
                    status: status,
                    side: min(proxy.size.width, proxy.size.height)
                )
                .frame(width: proxy.size.width, height: proxy.size.height)
            }
            .aspectRatio(1, contentMode: .fit)
        }
        .buttonStyle(KeyPressStyle())
        .sensoryFeedback(trigger: status) { _, newValue in
            guard hapticsEnabled else { return nil }
            switch newValue {
            case .succeeded: return .success
            case .failed: return .error
            case .idle, .running: return nil
            }
        }
        .accessibilityShowsLargeContentViewer { largeContent }
        .accessibilityLabel(name)
        .accessibilityValue(status.accessibilityText)
        .accessibilityHint(accessibilityHintText)
    }
}

public struct DeckEmptyKey: View {
    public init() {}

    public var body: some View {
        GeometryReader { proxy in
            let side = min(proxy.size.width, proxy.size.height)
            let shape = RoundedRectangle(cornerRadius: KeyFace.corner(side), style: .continuous)
            shape
                .fill(DeckColor.emptyKey)
                .overlay(shape.strokeBorder(DeckColor.emptyKeyBorder, lineWidth: 0.75))
                .frame(width: side, height: side)
                .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

extension DeckKey {
    private var name: String { title.isEmpty ? untitledName : title }

    private var accessibilityHintText: Text {
        if isFolder { return Text("Opens folder", bundle: .module) }
        if role == .navigation { return Text("Closes folder", bundle: .module) }
        return Text(verbatim: "")
    }

    private var largeContentTitle: String {
        let detail = status.accessibilityText
        return detail.isEmpty ? name : "\(name) — \(detail)"
    }

    @ViewBuilder private var largeContent: some View {
        switch icon {
        case .symbol(let symbol): Label(largeContentTitle, systemImage: symbol)
        case .image(let image), .cover(let image): Label { Text(largeContentTitle) } icon: { image.resizable().scaledToFit() }
        case .none: Text(largeContentTitle)
        }
    }
}

extension DeckKey.Status {
    public var accessibilityText: String {
        switch self {
        case .idle: ""
        case .running: String(localized: "Running", bundle: .module)
        case .succeeded: String(localized: "Done", bundle: .module)
        case .failed(let message?): String(localized: "Failed, \(message)", bundle: .module)
        case .failed(nil): String(localized: "Failed", bundle: .module)
        }
    }
}

public extension EnvironmentValues {
    @Entry var deckHapticsEnabled: Bool = true
}

extension EnvironmentValues {
    @Entry var deckKeyIsPressed: Bool = false
}

struct KeyPressStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.deckHapticsEnabled) private var hapticsEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .environment(\.deckKeyIsPressed, configuration.isPressed)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.92 : 1)
            .animation(
                reduceMotion ? nil : (configuration.isPressed ? .easeOut(duration: 0.06) : .spring(response: 0.3, dampingFraction: 0.55)),
                value: configuration.isPressed
            )
            .sensoryFeedback(.impact(weight: .medium), trigger: configuration.isPressed) { _, isPressed in
                isPressed && hapticsEnabled
            }
    }
}

struct KeyFace: View {
    let title: String
    let icon: DeckKey.Icon
    let background: KeyColor?
    let isFolder: Bool
    let role: DeckKey.Role
    let status: DeckKey.Status
    let side: CGFloat

    @Environment(\.deckKeyIsPressed) private var isPressed
    @Environment(\.isEnabled) private var isEnabled

    static func corner(_ side: CGFloat) -> CGFloat { (side * 0.2237).rounded() }
    static let minimumText: CGFloat = 10

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Self.corner(side), style: .continuous) }
    private var pad: CGFloat { max(4, (side * 0.08).rounded()) }
    private var horizontalPad: CGFloat { max(3, (pad * 0.75).rounded()) }
    private var folderInset: CGFloat { max(6, (side * 0.11).rounded()) }
    private var titleSize: CGFloat { min(max(side * 0.11, Self.minimumText), 20) }
    private var bigTitleSize: CGFloat { max(min(side * 0.18, 36), Self.minimumText) }
    private var maxGlyphSize: CGFloat { min(side * (caption == nil ? 0.5 : 0.4), 76) }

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

    private var fill: Color {
        if isFailed { return KeyColor.failure.color }
        if role == .navigation { return DeckColor.navigationKey }
        return background?.color ?? DeckColor.key
    }

    private var prefersDarkGlyph: Bool {
        !isFailed && cover == nil && role != .navigation && background?.prefersDarkGlyph == true
    }

    private var onFill: Color { prefersDarkGlyph ? .black : .white }

    private var captionColor: Color {
        role == .navigation && status == .idle ? .white.opacity(0.82) : onFill
    }

    private var pressedTint: Color {
        if cover != nil { return .black.opacity(0.22) }
        return prefersDarkGlyph ? .black.opacity(0.16) : .white.opacity(0.14)
    }

    private var hairline: LinearGradient {
        if cover != nil {
            return LinearGradient(colors: [.white.opacity(0.16), .white.opacity(0.06)], startPoint: .top, endPoint: .bottom)
        }
        if role == .navigation {
            return LinearGradient(colors: [.white.opacity(0.18), .white.opacity(0.08)], startPoint: .top, endPoint: .bottom)
        }
        if prefersDarkGlyph {
            return LinearGradient(colors: [.black.opacity(0.08), .black.opacity(0.03)], startPoint: .top, endPoint: .bottom)
        }
        return LinearGradient(colors: [.white.opacity(0.14), .white.opacity(0.04)], startPoint: .top, endPoint: .bottom)
    }

    var body: some View {
        ZStack {
            if let cover {
                coverArt(cover)
            }
            content
            if isFolder {
                Image(systemName: "chevron.forward")
                    .font(.system(size: max(9, titleSize * 0.85), weight: .bold))
                    .foregroundStyle(onFill.opacity(0.85))
                    .shadow(color: .black.opacity(cover == nil ? 0 : 0.7), radius: 2, y: 1)
                    .padding(folderInset)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
            }
        }
        .frame(width: side, height: side)
        .background(fill, in: shape)
        .clipShape(shape)
        .overlay(shape.strokeBorder(hairline, lineWidth: 0.75))
        .overlay(shape.fill(isPressed ? pressedTint : .clear))
        .contentShape(shape)
        .opacity(isEnabled ? 1 : 0.35)
        .animation(.easeInOut(duration: 0.2), value: status)
        .animation(.easeInOut(duration: 0.25), value: isEnabled)
    }

    @ViewBuilder private var content: some View {
        if isTextOnly, status == .idle {
            if let caption {
                let fit = KeyCaption.fit(caption, size: bigTitleSize, weight: .bold, width: side - 2 * horizontalPad, lines: 3)
                Text(caption)
                    .font(.system(size: fit.size, weight: .bold))
                    .foregroundStyle(captionColor)
                    .multilineTextAlignment(.center)
                    .lineLimit(fit.lines)
                    .minimumScaleFactor(min(1, Self.minimumText / fit.size))
                    .padding(.horizontal, horizontalPad)
                    .padding(.vertical, pad)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else if cover != nil, status == .idle {
            if let caption {
                let fit = smallFit(caption)
                Text(caption)
                    .font(.system(size: fit.size, weight: .semibold))
                    .foregroundStyle(.white)
                    .shadow(color: .black.opacity(0.65), radius: 3, y: 1)
                    .multilineTextAlignment(.center)
                    .lineLimit(fit.lines)
                    .minimumScaleFactor(0.75)
                    .padding(.horizontal, horizontalPad)
                    .padding(.bottom, pad)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
            }
        } else {
            VStack(spacing: max(2, (side * 0.04).rounded())) {
                GeometryReader { proxy in
                    center(in: proxy.size)
                        .frame(width: proxy.size.width, height: proxy.size.height)
                }
                .layoutPriority(0)

                if let caption {
                    let fit = smallFit(caption)
                    Text(caption)
                        .font(.system(size: fit.size, weight: .semibold))
                        .foregroundStyle(captionColor)
                        .multilineTextAlignment(.center)
                        .lineLimit(fit.lines)
                        .minimumScaleFactor(0.75)
                        .fixedSize(horizontal: false, vertical: true)
                        .layoutPriority(1)
                }
            }
            .padding(.horizontal, horizontalPad)
            .padding(.vertical, pad)
        }
    }

    private func smallFit(_ caption: String) -> (size: CGFloat, lines: Int) {
        KeyCaption.fit(caption, size: titleSize, weight: .semibold, width: side - 2 * horizontalPad, lines: 2)
    }

    private func coverArt(_ image: Image) -> some View {
        image
            .resizable()
            .scaledToFill()
            .frame(width: side, height: side)
            .overlay(alignment: .bottom) {
                if caption != nil {
                    LinearGradient(
                        stops: [
                            .init(color: .clear, location: 0),
                            .init(color: .black.opacity(0.14), location: 0.38),
                            .init(color: .black.opacity(0.55), location: 0.72),
                            .init(color: .black.opacity(0.8), location: 1),
                        ],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                    .frame(height: side * 0.62)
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

    @ViewBuilder private func center(in available: CGSize) -> some View {
        let fittedGlyph = max(12, min(maxGlyphSize, available.height * 0.78, available.width * 0.72))
        switch status {
        case .idle:
            artwork(in: available, glyphSize: fittedGlyph)
                .transition(.opacity)
        case .running:
            ProgressView()
                .tint(onFill)
                .controlSize(available.height >= 44 && side >= 80 ? .large : .regular)
                .transition(.opacity)
        case .succeeded:
            Image(systemName: "checkmark")
                .font(.system(size: fittedGlyph, weight: .bold))
                .foregroundStyle(background == nil && cover == nil ? DeckColor.success : onFill)
                .contentTransition(.symbolEffect(.replace))
                .transition(.opacity)
        case .failed:
            Image(systemName: "xmark")
                .font(.system(size: fittedGlyph, weight: .bold))
                .foregroundStyle(.white)
                .contentTransition(.symbolEffect(.replace))
                .transition(.opacity)
        }
    }

    @ViewBuilder private func artwork(in available: CGSize, glyphSize: CGFloat) -> some View {
        switch icon {
        case .symbol(let name):
            Image(systemName: name)
                .font(.system(size: glyphSize, weight: .semibold))
                .foregroundStyle(role == .navigation ? .white.opacity(0.88) : onFill)
        case .image(let image):
            let maxImageSide = min(maxGlyphSize * 1.6, available.width, available.height)
            image
                .resizable()
                .scaledToFit()
                .frame(width: max(0, maxImageSide), height: max(0, maxImageSide))
        case .cover, .none:
            EmptyView()
        }
    }
}

enum KeyCaption {
    static let smallest: CGFloat = 5

    /// The size at which the widest word fits the width, so that no word is broken over two lines.
    static func fit(_ caption: String, size: CGFloat, weight: UIFont.Weight, width: CGFloat, lines: Int) -> (size: CGFloat, lines: Int) {
        let font = UIFont.systemFont(ofSize: size, weight: weight)
        // Chinese and Japanese may break between any two characters.
        let words = caption.split { character in
            character.isWhitespace || character == "-" || character.unicodeScalars.contains {
                $0.properties.isIdeographic || (0x3040...0x30FF).contains($0.value)
            }
        }
        let widest = words.map { (String($0) as NSString).size(withAttributes: [.font: font]).width }.max() ?? 0
        guard widest > width else { return (size, lines) }
        // Smaller sizes of the system font are set a little wider than proportion says.
        let fitted = (size * width / widest * 0.94 * 2).rounded(.down) / 2
        return fitted >= smallest ? (fitted, lines) : (smallest, 1)
    }
}
