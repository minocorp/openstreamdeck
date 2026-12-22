package ai.minocorp.openstreamdeck.ui

import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DeckGridMetricsTest {
    @Test
    fun phoneLandscapeFitsFiveByThree() {
        val metrics = DeckGridMetrics.fitting(columns = 5, rows = 3, width = 790f, height = 350f, spacing = 12f)
        assertEquals(5, metrics.columns)
        assertEquals(3, metrics.rows)
        assertEquals(108, metrics.side)
    }

    @Test
    fun wideGridsFitTheWidth() {
        val metrics = DeckGridMetrics.fitting(columns = 8, rows = 4, width = 1146f, height = 720f, spacing = 16f)
        assertEquals(129, metrics.side)
    }

    @Test
    fun noRoomMeansNoKeys() {
        assertEquals(0, DeckGridMetrics.fitting(columns = 5, rows = 3, width = 0f, height = 0f, spacing = 12f).side)
        assertEquals(1, DeckGridMetrics.fitting(columns = 0, rows = 0, width = 100f, height = 100f, spacing = 12f).columns)
    }

    @Test
    fun gridAlwaysFits() {
        val cases = listOf(2 to 2, 3 to 2, 5 to 3, 3 to 5, 8 to 4, 4 to 8, 8 to 8)
        for ((columns, rows) in cases) {
            val metrics = DeckGridMetrics.fitting(columns = columns, rows = rows, width = 358f, height = 640f, spacing = 12f)
            assertTrue(metrics.side > 0)
            assertTrue(metrics.columns * metrics.side + (metrics.columns - 1) * 12 <= 358)
            assertTrue(metrics.rows * metrics.side + (metrics.rows - 1) * 12 <= 640)
        }
    }

    @Test
    fun adaptiveSpacingTightensForDenseGrids() {
        assertEquals(12.dp, DeckGridMetrics.spacing(columns = 5, rows = 3, compact = true))
        assertEquals(8.dp, DeckGridMetrics.spacing(columns = 6, rows = 4, compact = true))
        assertEquals(6.dp, DeckGridMetrics.spacing(columns = 8, rows = 4, compact = true))
        assertEquals(12.dp, DeckGridMetrics.spacing(columns = 6, rows = 4, compact = false))
        assertEquals(10.dp, DeckGridMetrics.spacing(columns = 8, rows = 4, compact = false))
    }
}

class KeyContrastTest {
    @Test
    fun paletteKeepsWhiteGlyphs() {
        val palette = listOf(
            0xE9152D, 0xC55300, 0x008932, 0x008575, 0x008198, 0x007EAE,
            0x1E6EF4, 0x564ADE, 0xB02FC2, 0xE7124D, 0x956D51, 0x6C6C70,
        )
        for (rgb in palette) {
            assertFalse("Expected white glyph for 0x${rgb.toString(16)}", KeyContrast.prefersDarkGlyph(rgb))
            assertTrue(KeyContrast.ratio(rgb, 0xFFFFFF) >= KeyContrast.MINIMUM_TEXT_RATIO)
        }
    }

    @Test
    fun brightColorsGetDarkGlyphs() {
        assertTrue(KeyColor.of(0xFFCC00).prefersDarkGlyph)
        assertTrue(KeyContrast.prefersDarkGlyph(0x00C0E8))
        assertFalse(KeyContrast.prefersDarkGlyph(0x1F1F1F))
    }

    @Test
    fun ignoresBitsAboveRgb() {
        assertEquals(0x1E6EF4, KeyColor.of(0xFF1E6EF4.toInt()).rgb)
    }
}
