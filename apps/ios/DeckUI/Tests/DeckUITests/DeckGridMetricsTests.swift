import CoreGraphics
import Testing
@testable import DeckUI

struct DeckGridMetricsTests {
    @Test func iPhonePortraitUsesThreeByFive() {
        let metrics = DeckGridMetrics.best(capacity: 15, in: CGSize(width: 358, height: 640), spacing: 12)
        #expect(metrics.columns == 3)
        #expect(metrics.rows == 5)
        #expect(metrics.side == 111)
    }

    @Test func iPadLandscapeUsesFiveByThree() {
        let metrics = DeckGridMetrics.best(capacity: 15, in: CGSize(width: 1146, height: 720), spacing: 16)
        #expect(metrics.columns == 5)
        #expect(metrics.rows == 3)
    }

    @Test func emptyDeckHasNoKeys() {
        let metrics = DeckGridMetrics.best(capacity: 0, in: CGSize(width: 358, height: 640), spacing: 12)
        #expect(metrics.side == 0)
    }

    @Test(arguments: [1, 2, 5, 6, 9, 12, 15, 20, 32])
    func gridAlwaysFits(capacity: Int) {
        let size = CGSize(width: 358, height: 640)
        let metrics = DeckGridMetrics.best(capacity: capacity, in: size, spacing: 12)
        #expect(metrics.columns * metrics.rows >= capacity)
        #expect(CGFloat(metrics.columns) * metrics.side + CGFloat(metrics.columns - 1) * 12 <= size.width)
        #expect(CGFloat(metrics.rows) * metrics.side + CGFloat(metrics.rows - 1) * 12 <= size.height)
    }
}

struct KeyContrastTests {
    @Test(arguments: [0xE9152D, 0xC55300, 0x008932, 0x008575, 0x008198, 0x007EAE, 0x1E6EF4, 0x564ADE, 0xB02FC2, 0xE7124D, 0x956D51, 0x6C6C70] as [UInt32])
    func paletteKeepsWhiteGlyphs(rgb: UInt32) {
        #expect(!KeyContrast.prefersDarkGlyph(on: rgb))
        #expect(KeyContrast.ratio(rgb, 0xFFFFFF) >= KeyContrast.minimumTextRatio)
    }

    @Test func brightColorsGetDarkGlyphs() {
        #expect(KeyColor(rgb: 0xFFCC00).prefersDarkGlyph)
        #expect(KeyContrast.prefersDarkGlyph(on: 0x00C0E8))
        #expect(!KeyContrast.prefersDarkGlyph(on: 0x1F1F1F))
    }

    @Test func ignoresBitsAboveRGB() {
        #expect(KeyColor(rgb: 0xFF1E6EF4).rgb == 0x1E6EF4)
    }
}
