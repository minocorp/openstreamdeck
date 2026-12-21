package ai.minocorp.openstreamdeck.ui

import androidx.compose.ui.graphics.Color
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

@JvmInline
value class KeyColor private constructor(val rgb: Int) {
    val color: Color
        get() = Color(
            red = ((rgb ushr 16) and 0xFF) / 255f,
            green = ((rgb ushr 8) and 0xFF) / 255f,
            blue = (rgb and 0xFF) / 255f,
        )

    val prefersDarkGlyph: Boolean
        get() = KeyContrast.prefersDarkGlyph(rgb)

    val glyph: Color
        get() = if (prefersDarkGlyph) Color.Black else Color.White

    companion object {
        val Failure = of(0xE9152D)

        fun of(rgb: Int): KeyColor = KeyColor(rgb and 0xFFFFFF)
    }
}

object KeyContrast {
    const val MINIMUM_TEXT_RATIO = 4.5

    fun relativeLuminance(rgb: Int): Double {
        fun channel(value: Int): Double {
            val c = value / 255.0
            return if (c <= 0.04045) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
        }
        return 0.2126 * channel((rgb ushr 16) and 0xFF) +
            0.7152 * channel((rgb ushr 8) and 0xFF) +
            0.0722 * channel(rgb and 0xFF)
    }

    fun ratio(a: Int, b: Int): Double {
        val la = relativeLuminance(a)
        val lb = relativeLuminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }

    fun prefersDarkGlyph(onRgb: Int): Boolean {
        val white = ratio(onRgb, 0xFFFFFF)
        return white < MINIMUM_TEXT_RATIO && ratio(onRgb, 0x000000) > white
    }
}
