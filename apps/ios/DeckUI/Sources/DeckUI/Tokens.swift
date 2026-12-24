import SwiftUI
import UIKit

public enum DeckSpacing {
    public static let xs: CGFloat = 4
    public static let sm: CGFloat = 8
    public static let md: CGFloat = 12
    public static let lg: CGFloat = 16
    public static let xl: CGFloat = 24
}

public enum DeckColor {
    public static let background = Color(uiColor: .systemGroupedBackground)
    public static let deck = Color.black
    public static let key = Color(white: 0.12)
    public static let navigationKey = Color(white: 0.09)
    public static let emptyKey = Color(white: 0.045)
    public static let emptyKeyBorder = Color.white.opacity(0.055)
    public static let accent = Color(.sRGB, red: 30 / 255, green: 110 / 255, blue: 244 / 255)
    public static let success = Color(uiColor: .systemGreen)
    public static let warning = Color(uiColor: .systemOrange)
    public static let failure = Color(uiColor: .systemRed)
}

extension View {
    /// Liquid Glass where the system has it, a material before that.
    @ViewBuilder public func deckGlass(in shape: some Shape, interactive: Bool = false) -> some View {
        if #available(iOS 26, *) {
            glassEffect(interactive ? .regular.interactive() : .regular, in: shape)
        } else {
            background(.regularMaterial, in: shape)
        }
    }
}

public struct DeckIconMark: View {
    private let size: CGFloat

    public init(size: CGFloat = 72) {
        self.size = size
    }

    public var body: some View {
        let shape = RoundedRectangle(cornerRadius: (size * 0.2237).rounded(), style: .continuous)
        Canvas { context, canvasSize in
            let s = min(canvasSize.width, canvasSize.height)
            let scale = s / 1024
            let cell = 192 * scale
            let radius = 44 * scale
            let origins: [CGFloat] = [188, 416, 644]

            for row in 0..<3 {
                for col in 0..<3 {
                    let rect = CGRect(x: origins[col] * scale, y: origins[row] * scale, width: cell, height: cell)
                    let path = Path(roundedRect: rect, cornerRadius: radius, style: .continuous)
                    if row == 1 && col == 1 {
                        context.fill(path, with: .color(DeckColor.accent))
                    } else {
                        context.fill(path, with: .color(.white.opacity(0.18)))
                    }
                }
            }
        }
        .frame(width: size, height: size)
        .background(
            LinearGradient(
                colors: [Color(white: 0.13), Color(white: 0.085)],
                startPoint: .top,
                endPoint: .bottom
            ),
            in: shape
        )
        .overlay(shape.strokeBorder(.white.opacity(0.1), lineWidth: 0.75))
        .accessibilityHidden(true)
    }
}
