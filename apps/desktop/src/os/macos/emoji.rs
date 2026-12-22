use image::RgbaImage;
use objc2::rc::autoreleasepool;
use objc2_core_foundation::{CFMutableAttributedString, CFRange, CFRetained, CFString, CGFloat};
use objc2_core_graphics::CGContext;
use objc2_core_text::{CTFont, CTLine, kCTFontAttributeName};

use super::icons::Bitmap;

pub fn render(emoji: &str, size: u32) -> Option<RgbaImage> {
    if emoji.is_empty() || size == 0 {
        return None;
    }
    autoreleasepool(|_| {
        let bitmap = Bitmap::new(size)?;
        let side = CGFloat::from(size);
        let probe = emoji_line(emoji, 100.0)?;
        let bounds = unsafe { probe.image_bounds(Some(&bitmap.context)) };
        let longest = bounds.size.width.max(bounds.size.height);
        if longest <= 0.0 {
            return None;
        }
        // Clamp font size so tiny punctuation or symbols do not explode out of bounds.
        let font_size = (100.0 * side / longest).clamp(1.0, side * 4.0);
        let line = emoji_line(emoji, font_size)?;
        let bounds = unsafe { line.image_bounds(Some(&bitmap.context)) };
        CGContext::set_text_position(
            Some(&bitmap.context),
            (side - bounds.size.width) / 2.0 - bounds.origin.x,
            (side - bounds.size.height) / 2.0 - bounds.origin.y,
        );
        unsafe { line.draw(&bitmap.context) };
        bitmap.into_image()
    })
}

fn emoji_line(text: &str, size: CGFloat) -> Option<CFRetained<CTLine>> {
    let font = unsafe { CTFont::with_name(&CFString::from_str("AppleColorEmoji"), size, std::ptr::null()) };
    let string = CFMutableAttributedString::new(None, 0)?;
    let length = text.encode_utf16().count() as isize;
    unsafe {
        CFMutableAttributedString::replace_string(Some(&string), CFRange::new(0, 0), Some(&CFString::from_str(text)));
        CFMutableAttributedString::set_attribute(
            Some(&string),
            CFRange::new(0, length),
            Some(kCTFontAttributeName),
            Some(&font),
        );
        Some(CTLine::with_attributed_string(&string))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_color_emoji() {
        let image = render("🚀", 230).unwrap();
        assert_eq!(image.dimensions(), (230, 230));
        let opaque: Vec<(u32, u32)> =
            image.enumerate_pixels().filter(|(_, _, p)| p[3] > 128).map(|(x, y, _)| (x, y)).collect();
        assert!(opaque.len() > 230 * 230 / 4);
        let colorful = image.pixels().filter(|p| p[3] > 128 && (p[0] as i32 - p[2] as i32).abs() > 40).count();
        assert!(colorful > 1000);
        let (xs, ys): (Vec<u32>, Vec<u32>) = opaque.into_iter().unzip();
        let width = xs.iter().max().unwrap() - xs.iter().min().unwrap();
        let height = ys.iter().max().unwrap() - ys.iter().min().unwrap();
        assert!(width.max(height) >= 220, "{width}x{height}");
    }
}
