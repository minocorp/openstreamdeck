import SwiftUI

public struct KeyColor: Hashable, Sendable {
    public let rgb: UInt32

    public init(rgb: UInt32) {
        self.rgb = rgb & 0xFFFFFF
    }

    public static let failure = KeyColor(rgb: 0xE9152D)

    public var color: Color {
        Color(
            .sRGB,
            red: Double((rgb >> 16) & 0xFF) / 255,
            green: Double((rgb >> 8) & 0xFF) / 255,
            blue: Double(rgb & 0xFF) / 255
        )
    }

    public var prefersDarkGlyph: Bool { KeyContrast.prefersDarkGlyph(on: rgb) }

    public var glyph: Color { prefersDarkGlyph ? .black : .white }
}

public enum KeyContrast {
    public static let minimumTextRatio = 4.5

    public static func relativeLuminance(rgb: UInt32) -> Double {
        func channel(_ value: UInt32) -> Double {
            let c = Double(value) / 255
            return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel((rgb >> 16) & 0xFF)
            + 0.7152 * channel((rgb >> 8) & 0xFF)
            + 0.0722 * channel(rgb & 0xFF)
    }

    public static func ratio(_ a: UInt32, _ b: UInt32) -> Double {
        let (la, lb) = (relativeLuminance(rgb: a), relativeLuminance(rgb: b))
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }

    public static func prefersDarkGlyph(on rgb: UInt32) -> Bool {
        let white = ratio(rgb, 0xFFFFFF)
        return white < minimumTextRatio && ratio(rgb, 0x000000) > white
    }
}
