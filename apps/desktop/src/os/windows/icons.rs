use std::{mem::size_of, path::Path};

use image::RgbaImage;
use windows::{
    Win32::{
        Foundation::SIZE,
        Graphics::Gdi::{
            BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, GetDC, GetDIBits, GetObjectW, HBITMAP,
            ReleaseDC,
        },
        UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY},
    },
    core::PCWSTR,
};

use super::{ComGuard, OwnedBitmap, apps::APPS_FOLDER_PREFIX, to_wide};
use crate::os::AppIcon;

pub fn app_icon(target: &str, size: u32) -> Option<RgbaImage> {
    if !is_valid_icon_target(target) {
        return None;
    }
    extract_shell_icon(target, size)
}

pub fn key_app_icon(target: &str, size: u32) -> Option<AppIcon> {
    let image = app_icon(target, size)?;
    let covers = is_full_bleed_tile(&image);
    Some(AppIcon { image, covers })
}

fn is_valid_icon_target(target: &str) -> bool {
    if target.get(..APPS_FOLDER_PREFIX.len()).is_some_and(|start| start.eq_ignore_ascii_case(APPS_FOLDER_PREFIX)) {
        return target.len() > APPS_FOLDER_PREFIX.len();
    }
    let path = Path::new(target);
    path.is_absolute() && path.exists()
}

/// Checks whether a Windows app icon is an opaque square tile (such as some MSIX or Adobe icons) rather than a
/// transparent cutout silhouette. Only full-bleed tiles cover the whole key without cropping artwork.
fn is_full_bleed_tile(image: &RgbaImage) -> bool {
    let (w, h) = image.dimensions();
    if w < 8 || h < 8 {
        return false;
    }
    let inset = (w.min(h) / 32).max(1);
    let points = [
        (inset, inset),
        (w - 1 - inset, inset),
        (inset, h - 1 - inset),
        (w - 1 - inset, h - 1 - inset),
        (w / 2, inset),
        (w / 2, h - 1 - inset),
        (inset, h / 2),
        (w - 1 - inset, h / 2),
    ];
    points.into_iter().all(|(x, y)| image.get_pixel(x, y)[3] >= 245)
}

fn extract_shell_icon(target: &str, size: u32) -> Option<RgbaImage> {
    let _com = ComGuard::init();
    let wide = to_wide(target);
    let factory: IShellItemImageFactory = unsafe { SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None) }.ok()?;
    let hbitmap =
        unsafe { factory.GetImage(SIZE { cx: size as i32, cy: size as i32 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK) }
            .ok()?;
    let _bitmap = OwnedBitmap(hbitmap);
    hbitmap_to_rgba(hbitmap)
}

fn hbitmap_to_rgba(hbitmap: HBITMAP) -> Option<RgbaImage> {
    let mut bm = BITMAP::default();
    if unsafe { GetObjectW(hbitmap.into(), size_of::<BITMAP>() as i32, Some((&mut bm as *mut BITMAP).cast())) } == 0 {
        return None;
    }
    let width = u32::try_from(bm.bmWidth).ok()?;
    let height = bm.bmHeight.unsigned_abs();
    if width == 0 || height == 0 {
        return None;
    }

    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: -(height as i32), // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };

    let mut bgra = vec![0u8; (width * height * 4) as usize];
    let hdc = unsafe { GetDC(None) };
    let rows = unsafe { GetDIBits(hdc, hbitmap, 0, height, Some(bgra.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS) };
    unsafe { ReleaseDC(None, hdc) };
    if rows == 0 {
        return None;
    }

    let chunks = bgra.as_chunks::<4>().0;
    let has_alpha = chunks.iter().any(|px| px[3] != 0);
    // IShellItemImageFactory commonly returns premultiplied PARGB32 bitmaps; detect and unpremultiply so edges
    // do not get dark fringes when composited over colored keys.
    let premultiplied = has_alpha
        && chunks.iter().any(|px| px[3] > 0 && px[3] < 255)
        && chunks.iter().all(|px| px[0] <= px[3] && px[1] <= px[3] && px[2] <= px[3]);

    let mut rgba = vec![0u8; bgra.len()];
    for (src, dst) in chunks.iter().zip(rgba.as_chunks_mut::<4>().0.iter_mut()) {
        if !has_alpha {
            dst[0] = src[2];
            dst[1] = src[1];
            dst[2] = src[0];
            dst[3] = 255;
        } else if premultiplied && src[3] > 0 && src[3] < 255 {
            let alpha = u16::from(src[3]);
            dst[0] = ((u16::from(src[2]) * 255 + alpha / 2) / alpha).min(255) as u8;
            dst[1] = ((u16::from(src[1]) * 255 + alpha / 2) / alpha).min(255) as u8;
            dst[2] = ((u16::from(src[0]) * 255 + alpha / 2) / alpha).min(255) as u8;
            dst[3] = src[3];
        } else {
            dst[0] = src[2];
            dst[1] = src[1];
            dst[2] = src[0];
            dst[3] = src[3];
        }
    }
    RgbaImage::from_raw(width, height, rgba)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_app_icons() {
        let notepad = r"C:\Windows\System32\notepad.exe";
        let image = app_icon(notepad, 128).unwrap();
        assert_eq!(image.dimensions(), (128, 128));
        assert!(image.pixels().any(|p| p[3] > 200));
        assert!(app_icon(r"C:\nope.exe", 128).is_none());
    }

    #[test]
    fn distinguishes_tile_and_silhouette_icons() {
        let tile = RgbaImage::from_pixel(64, 64, image::Rgba([30, 110, 244, 255]));
        assert!(is_full_bleed_tile(&tile));
        let mut silhouette = RgbaImage::new(64, 64);
        for y in 16..48 {
            for x in 16..48 {
                silhouette.put_pixel(x, y, image::Rgba([30, 110, 244, 255]));
            }
        }
        assert!(!is_full_bleed_tile(&silhouette));
    }

    #[test]
    fn a_path_with_korean_names_is_a_target_like_any_other() {
        // The sixteen bytes that the prefix is long end inside a character here.
        assert!(!is_valid_icon_target("C:\\사용자\\바탕 화면\\없는 파일.exe"));
        assert!(is_valid_icon_target("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"));
    }

    #[test]
    fn draws_the_icons_of_start_menu_entries() {
        let apps = crate::os::windows::apps::installed_apps();
        assert!(apps.iter().take(10).any(|app| app_icon(&app.path, 64).is_some()));
    }
}
