use image::RgbaImage;
use windows::{
    Win32::{
        Graphics::{
            Direct2D::{
                Common::{D2D_RECT_F, D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_COLOR_F, D2D1_PIXEL_FORMAT},
                D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT, D2D1_FACTORY_TYPE_SINGLE_THREADED,
                D2D1_RENDER_TARGET_PROPERTIES, D2D1_RENDER_TARGET_TYPE_SOFTWARE, D2D1CreateFactory, ID2D1Factory,
                ID2D1RenderTarget,
            },
            DirectWrite::{
                DWRITE_FACTORY_TYPE_SHARED, DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL,
                DWRITE_FONT_WEIGHT_NORMAL, DWRITE_PARAGRAPH_ALIGNMENT_CENTER, DWRITE_TEXT_ALIGNMENT_CENTER,
                DWriteCreateFactory, IDWriteFactory,
            },
            Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM,
            Imaging::{
                CLSID_WICImagingFactory, GUID_WICPixelFormat32bppPBGRA, IWICImagingFactory, WICBitmapCacheOnLoad,
            },
        },
        System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance},
    },
    core::w,
};

use super::ComGuard;

pub fn render(text: &str, size: u32) -> Option<RgbaImage> {
    if text.is_empty() || size == 0 {
        return None;
    }
    let _com = ComGuard::init();
    let wic: IWICImagingFactory =
        unsafe { CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER) }.ok()?;
    let d2d: ID2D1Factory = unsafe { D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None) }.ok()?;
    let dwrite: IDWriteFactory = unsafe { DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED) }.ok()?;

    let probe_size = 256u32;
    let probe = draw_emoji_bitmap(&wic, &d2d, &dwrite, text, probe_size, 140.0)?;
    let (min_x, min_y, max_x, max_y) = ink_bounds(&probe)?;
    let ink_w = (max_x - min_x + 1) as f32;
    let ink_h = (max_y - min_y + 1) as f32;
    let longest = ink_w.max(ink_h);
    if longest <= 0.0 {
        return None;
    }

    // Re-render at the exact font size so the ink fills `size`, clamped so tiny glyphs never explode.
    let font_size = (140.0 * (size as f32 * 0.96) / longest).clamp(1.0, size as f32 * 4.0);
    let canvas_size = (size * 3 / 2).max(size + 32);
    let rendered = draw_emoji_bitmap(&wic, &d2d, &dwrite, text, canvas_size, font_size)?;
    let (rx0, ry0, rx1, ry1) = ink_bounds(&rendered)?;
    let rw = rx1 - rx0 + 1;
    let rh = ry1 - ry0 + 1;
    let cropped = image::imageops::crop_imm(&rendered, rx0, ry0, rw, rh).to_image();
    let fitted = if rw > size || rh > size {
        let scale = f64::from(size) / f64::from(rw.max(rh));
        let nw = ((f64::from(rw) * scale).round() as u32).max(1);
        let nh = ((f64::from(rh) * scale).round() as u32).max(1);
        image::imageops::resize(&cropped, nw, nh, image::imageops::FilterType::Lanczos3)
    } else {
        cropped
    };
    let mut output = RgbaImage::new(size, size);
    let ox = i64::from((size - fitted.width()) / 2);
    let oy = i64::from((size - fitted.height()) / 2);
    image::imageops::overlay(&mut output, &fitted, ox, oy);
    Some(output)
}

fn draw_emoji_bitmap(
    wic: &IWICImagingFactory,
    d2d: &ID2D1Factory,
    dwrite: &IDWriteFactory,
    text: &str,
    canvas: u32,
    font_size: f32,
) -> Option<RgbaImage> {
    let bitmap =
        unsafe { wic.CreateBitmap(canvas, canvas, &GUID_WICPixelFormat32bppPBGRA, WICBitmapCacheOnLoad) }.ok()?;
    let props = D2D1_RENDER_TARGET_PROPERTIES {
        r#type: D2D1_RENDER_TARGET_TYPE_SOFTWARE,
        pixelFormat: D2D1_PIXEL_FORMAT { format: DXGI_FORMAT_B8G8R8A8_UNORM, alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED },
        dpiX: 96.0,
        dpiY: 96.0,
        ..Default::default()
    };
    let target: ID2D1RenderTarget = unsafe { d2d.CreateWicBitmapRenderTarget(&bitmap, &props) }.ok()?;
    let format = unsafe {
        dwrite.CreateTextFormat(
            w!("Segoe UI Emoji"),
            None,
            DWRITE_FONT_WEIGHT_NORMAL,
            DWRITE_FONT_STYLE_NORMAL,
            DWRITE_FONT_STRETCH_NORMAL,
            font_size,
            w!("en-US"),
        )
    }
    .ok()?;
    unsafe {
        let _ = format.SetTextAlignment(DWRITE_TEXT_ALIGNMENT_CENTER);
        let _ = format.SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
    }
    let brush = unsafe { target.CreateSolidColorBrush(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 1.0 }, None) }.ok()?;
    let wide: Vec<u16> = text.encode_utf16().collect();
    let rect = D2D_RECT_F { left: 0.0, top: 0.0, right: canvas as f32, bottom: canvas as f32 };
    unsafe {
        target.BeginDraw();
        target.Clear(Some(&D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.0 }));
        target.DrawText(&wide, &format, &rect, &brush, D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT, Default::default());
        target.EndDraw(None, None).ok()?;
    }

    let stride = canvas * 4;
    let mut pbgra = vec![0u8; (stride * canvas) as usize];
    unsafe { bitmap.CopyPixels(std::ptr::null(), stride, &mut pbgra) }.ok()?;
    let mut rgba = vec![0u8; pbgra.len()];
    for (src, dst) in pbgra.as_chunks::<4>().0.iter().zip(rgba.as_chunks_mut::<4>().0.iter_mut()) {
        let alpha = u16::from(src[3]);
        if alpha == 0 {
            continue;
        }
        let unpremul = |c: u8| {
            if alpha == 255 { c } else { ((u16::from(c) * 255 + alpha / 2) / alpha).min(255) as u8 }
        };
        dst[0] = unpremul(src[2]);
        dst[1] = unpremul(src[1]);
        dst[2] = unpremul(src[0]);
        dst[3] = src[3];
    }
    RgbaImage::from_raw(canvas, canvas, rgba)
}

fn ink_bounds(image: &RgbaImage) -> Option<(u32, u32, u32, u32)> {
    let mut min_x = u32::MAX;
    let mut min_y = u32::MAX;
    let mut max_x = 0u32;
    let mut max_y = 0u32;
    for (x, y, px) in image.enumerate_pixels() {
        if px[3] > 8 {
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }
    (min_x <= max_x && min_y <= max_y).then_some((min_x, min_y, max_x, max_y))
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
        assert!(opaque.len() > 230 * 230 / 6);
        let colorful = image.pixels().filter(|p| p[3] > 128 && (p[0] as i32 - p[2] as i32).abs() > 40).count();
        assert!(colorful > 500);
    }
}
