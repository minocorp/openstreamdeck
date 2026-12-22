use std::path::Path;

use image::{RgbaImage, imageops};
use objc2::rc::autoreleasepool;
use objc2_app_kit::NSWorkspace;
use objc2_core_foundation::{CFRetained, CGFloat, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGBitmapContextGetData, CGColorSpace, CGContext, CGImageAlphaInfo, CGImageByteOrderInfo,
    CGInterpolationQuality, kCGColorSpaceSRGB,
};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};

use crate::os::AppIcon;

/// macOS draws an app icon's rounded square 824 points wide on its 1024-point canvas, inside a shadow.
const ICON_BODY: f64 = 824.0 / 1024.0;
/// Covering keys keep 98% of that square, so its edges and corners fall just outside the key's.
const ICON_KEPT: f64 = 0.98;

pub(super) struct Bitmap {
    pub(super) context: CFRetained<CGContext>,
    size: u32,
}

impl Bitmap {
    pub(super) fn new(size: u32) -> Option<Bitmap> {
        let space = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB }))?;
        let info = CGImageAlphaInfo::PremultipliedLast.0 | CGImageByteOrderInfo::Order32Big.0;
        let side = size as usize;
        let context =
            unsafe { CGBitmapContextCreate(std::ptr::null_mut(), side, side, 8, side * 4, Some(&space), info) }?;
        Some(Bitmap { context, size })
    }

    pub(super) fn into_image(self) -> Option<RgbaImage> {
        let data = CGBitmapContextGetData(Some(&self.context)).cast::<u8>();
        if data.is_null() {
            return None;
        }
        let length = (self.size * self.size * 4) as usize;
        let mut pixels = unsafe { std::slice::from_raw_parts(data, length) }.to_vec();
        for [red, green, blue, alpha] in pixels.as_chunks_mut::<4>().0 {
            let opacity = u16::from(*alpha);
            if opacity > 0 && opacity < 255 {
                for channel in [red, green, blue] {
                    *channel = ((u16::from(*channel) * 255 + opacity / 2) / opacity).min(255) as u8;
                }
            }
        }
        RgbaImage::from_raw(self.size, self.size, pixels)
    }
}

pub fn app_icon(target: &str, size: u32) -> Option<RgbaImage> {
    let path = Path::new(target);
    if !path.is_absolute() || !path.exists() {
        return None;
    }
    let path = path.canonicalize().ok()?;
    autoreleasepool(|_| {
        let icon = NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(path.to_str()?));
        let side = CGFloat::from(size);
        let mut rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(side, side));
        let image = unsafe { icon.CGImageForProposedRect_context_hints(&mut rect, None, None) }?;
        let bitmap = Bitmap::new(size)?;
        CGContext::set_interpolation_quality(Some(&bitmap.context), CGInterpolationQuality::High);
        CGContext::draw_image(
            Some(&bitmap.context),
            CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(side, side)),
            Some(&image),
        );
        bitmap.into_image()
    })
}

pub fn key_app_icon(target: &str, size: u32) -> Option<AppIcon> {
    let full = app_icon(target, (f64::from(size) / (ICON_BODY * ICON_KEPT)).ceil() as u32)?;
    let side = (f64::from(full.width().min(full.height())) * ICON_BODY * ICON_KEPT)
        .round()
        .clamp(1.0, f64::from(full.width().min(full.height()))) as u32;
    let cropped =
        imageops::crop_imm(&full, (full.width() - side) / 2, (full.height() - side) / 2, side, side).to_image();
    let image =
        if side == size { cropped } else { imageops::resize(&cropped, size, size, imageops::FilterType::Lanczos3) };
    Some(AppIcon { image, covers: true })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_app_icons() {
        let image = app_icon("/System/Applications/Calculator.app", 320).unwrap();
        assert_eq!(image.dimensions(), (320, 320));
        assert!(image.get_pixel(160, 160)[3] > 200);
        assert!(app_icon("/nope.app", 320).is_none());
        let key_icon = key_app_icon("/System/Applications/Calculator.app", 512).unwrap();
        assert!(key_icon.covers);
        assert_eq!(key_icon.image.dimensions(), (512, 512));
    }
}
