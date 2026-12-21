import CoreGraphics
import Testing
@testable import DeckUI

struct DeckGridMetricsTests {
    @Test func iPhoneLandscapeFitsFiveByThree() {
        let metrics = DeckGridMetrics.fitting(columns: 5, rows: 3, in: CGSize(width: 790, height: 350), spacing: 12)
        #expect(metrics.columns == 5)
        #expect(metrics.rows == 3)
        #expect(metrics.side == 108)
    }

    @Test func wideGridsFitTheWidth() {
        let metrics = DeckGridMetrics.fitting(columns: 8, rows: 4, in: CGSize(width: 1146, height: 720), spacing: 16)
        #expect(metrics.side == 129)
    }

    @Test func noRoomMeansNoKeys() {
        #expect(DeckGridMetrics.fitting(columns: 5, rows: 3, in: .zero, spacing: 12).side == 0)
        #expect(DeckGridMetrics.fitting(columns: 0, rows: 0, in: CGSize(width: 100, height: 100), spacing: 12).columns == 1)
    }

    @Test(arguments: [(2, 2), (3, 2), (5, 3), (3, 5), (8, 4), (4, 8), (8, 8)])
    func gridAlwaysFits(columns: Int, rows: Int) {
        let size = CGSize(width: 358, height: 640)
        let metrics = DeckGridMetrics.fitting(columns: columns, rows: rows, in: size, spacing: 12)
        #expect(metrics.side > 0)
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
