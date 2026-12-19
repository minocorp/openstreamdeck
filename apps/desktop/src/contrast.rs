pub const MINIMUM_TEXT_RATIO: f64 = 4.5;

pub const WHITE: u32 = 0xFFFFFF;
pub const BLACK: u32 = 0x000000;

pub fn relative_luminance(rgb: u32) -> f64 {
    let channel = |shift: u32| {
        let value = f64::from((rgb >> shift) & 0xFF) / 255.0;
        if value <= 0.04045 {
            value / 12.92
        } else {
            ((value + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
}

pub fn ratio(a: u32, b: u32) -> f64 {
    let (a, b) = (relative_luminance(a), relative_luminance(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

pub fn glyph_color(background: Option<u32>) -> u32 {
    match background {
        Some(rgb) => {
            let white = ratio(rgb, WHITE);
            if white < MINIMUM_TEXT_RATIO && ratio(rgb, BLACK) > white {
                BLACK
            } else {
                WHITE
            }
        }
        None => WHITE,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn white_on_black_is_maximal() {
        assert!((ratio(WHITE, BLACK) - 21.0).abs() < 1e-9);
    }

    #[test]
    fn palette_keeps_white_glyphs() {
        for rgb in [0xE9152D, 0xC55300, 0x008932, 0x008575, 0x008198, 0x007EAE, 0x1E6EF4, 0x564ADE, 0xB02FC2, 0xE7124D, 0x956D51, 0x6C6C70] {
            assert_eq!(glyph_color(Some(rgb)), WHITE, "{rgb:06X}");
            assert!(ratio(rgb, WHITE) >= MINIMUM_TEXT_RATIO, "{rgb:06X}");
        }
    }

    #[test]
    fn light_backgrounds_get_black_glyphs() {
        assert_eq!(glyph_color(Some(0xFFCC00)), BLACK);
        assert_eq!(glyph_color(Some(0x00C0E8)), BLACK);
        assert_eq!(glyph_color(None), WHITE);
    }
}
