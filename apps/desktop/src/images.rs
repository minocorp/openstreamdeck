use std::{
    collections::{HashMap, HashSet},
    io::Cursor,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use bytes::Bytes;
use image::{ImageFormat, ImageReader, Rgb, RgbImage, RgbaImage, codecs::jpeg::JpegEncoder, imageops};
use resvg::{tiny_skia, usvg};
use sha2::{Digest, Sha256};

use crate::{
    config::{Action, Button, Icon, expand_home, is_url},
    contrast, icons,
    os::Os,
};

/// Pixels on each side of every image sent to phones: sharp on a large iPad key.
pub const SIZE: u32 = 512;
pub const GLYPH: u32 = 320;
pub const EMOJI: u32 = 368;
/// DeckColor.key on the phone, put behind the transparent parts of an image that covers a key.
pub const KEY_COLOR: u32 = 0x1F1F1F;
/// macOS draws an app icon's rounded square 824 points wide on its 1024-point canvas, inside a shadow.
const ICON_BODY: f64 = 824.0 / 1024.0;
/// Covering keys keep 98% of that square, so its edges and corners fall just outside the key's.
const ICON_KEPT: f64 = 0.98;
const JPEG_QUALITY: u8 = 85;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Source {
    Builtin {
        name: String,
        color: u32,
    },
    Emoji(String),
    /// An app's icon, cut to its rounded square so it covers the key.
    AppIcon {
        path: PathBuf,
        matte: u32,
    },
    /// A picture file. `cover` holds the color behind it when it covers the key.
    File {
        path: PathBuf,
        cover: Option<u32>,
    },
}

impl Source {
    pub fn of(button: &Button, root: &Path) -> Option<Source> {
        let matte = button.background_color.map_or(KEY_COLOR, |color| color.0);
        match button.icon.as_ref()? {
            Icon::Builtin { name } => Some(Source::Builtin {
                name: name.clone(),
                color: contrast::glyph_color(button.background_color.map(|color| color.0)),
            }),
            Icon::Emoji { value } => Some(Source::Emoji(value.clone())),
            Icon::AppIcon => match &button.action {
                Some(Action::Open { target }) if !is_url(target) => {
                    Some(Source::AppIcon { path: expand_home(target), matte })
                }
                _ => None,
            },
            Icon::Image { path, fill } => {
                let path = expand_home(path);
                Some(Source::File {
                    path: if path.is_absolute() { path } else { root.join(path) },
                    cover: fill.then_some(matte),
                })
            }
        }
    }

    /// Whether the image covers the whole key instead of sitting on it as an icon.
    pub fn covers(&self) -> bool {
        matches!(self, Source::AppIcon { .. } | Source::File { cover: Some(_), .. })
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Image {
    pub id: String,
    pub data: Bytes,
    pub media_type: &'static str,
}

pub struct Renderer {
    os: Arc<dyn Os>,
    cache: Mutex<HashMap<Source, Option<Image>>>,
}

impl Renderer {
    pub fn new(os: Arc<dyn Os>) -> Renderer {
        Renderer { os, cache: Mutex::default() }
    }

    pub fn image(&self, source: &Source) -> Option<Image> {
        if let Some(cached) = self.cache.lock().unwrap().get(source) {
            return cached.clone();
        }
        let image = render(source, self.os.as_ref()).map(|pixels| {
            let (data, media_type) = match pixels {
                Pixels::Icon(icon) => (encode(&icon), "image/png"),
                Pixels::Cover(cover) => (encode_jpeg(&cover), "image/jpeg"),
            };
            Image { id: content_id(&data), data: Bytes::from(data), media_type }
        });
        self.cache.lock().unwrap().insert(source.clone(), image.clone());
        image
    }

    pub fn find(&self, id: &str) -> Option<Image> {
        self.cache.lock().unwrap().values().flatten().find(|image| image.id == id).cloned()
    }

    pub fn retain(&self, sources: &HashSet<Source>) {
        self.cache.lock().unwrap().retain(|source, _| sources.contains(source));
    }

    pub fn refresh(&self) {
        self.cache.lock().unwrap().clear();
    }
}

pub fn content_id(bytes: &[u8]) -> String {
    hex::encode(&Sha256::digest(bytes)[..16])
}

/// An uploaded picture as PNG, its short side no longer than needed to cover a key.
pub fn normalize(bytes: &[u8]) -> image::ImageResult<(Vec<u8>, bool)> {
    let picture = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?.decode()?.into_rgba8();
    let short = picture.width().min(picture.height());
    let picture = if short > SIZE { scale(&picture, f64::from(SIZE) / f64::from(short)) } else { picture };
    let opaque = picture.pixels().all(|pixel| pixel[3] == u8::MAX);
    Ok((encode(&picture), opaque))
}

enum Pixels {
    /// Transparent around the artwork, drawn on the key's own color.
    Icon(RgbaImage),
    /// Opaque, filling the key.
    Cover(RgbImage),
}

fn render(source: &Source, os: &dyn Os) -> Option<Pixels> {
    match source {
        Source::Builtin { name, color } => builtin(name, *color).map(Pixels::Icon),
        Source::Emoji(text) => os.emoji(text, EMOJI).map(|emoji| Pixels::Icon(place(&emoji))),
        Source::AppIcon { path, matte } => {
            let icon = os.app_icon(path, (f64::from(SIZE) / (ICON_BODY * ICON_KEPT)).ceil() as u32)?;
            let kept = f64::from(icon.width().min(icon.height())) * ICON_BODY * ICON_KEPT;
            Some(Pixels::Cover(flatten(&center_square(&icon, kept.round() as u32), *matte)))
        }
        Source::File { path, cover } => {
            let picture = image::open(path).ok()?.into_rgba8();
            Some(match cover {
                Some(matte) => {
                    let short = picture.width().min(picture.height());
                    Pixels::Cover(flatten(&center_square(&picture, short), *matte))
                }
                None => Pixels::Icon(place(&fit(&picture, SIZE))),
            })
        }
    }
}

fn builtin(name: &str, color: u32) -> Option<RgbaImage> {
    let tree =
        usvg::Tree::from_str(&icons::svg(name, color)?, &usvg::Options::default(), &usvg::Resolvers::default()).ok()?;
    let mut pixmap = tiny_skia::Pixmap::new(SIZE, SIZE)?;
    let scale = GLYPH as f32 / 256.0;
    let offset = (SIZE - GLYPH) as f32 / 2.0;
    resvg::render(&tree, tiny_skia::Transform::from_row(scale, 0.0, 0.0, scale, offset, offset), &mut pixmap.as_mut());
    let mut image = RgbaImage::new(SIZE, SIZE);
    for (pixel, source) in image.pixels_mut().zip(pixmap.pixels()) {
        let color = source.demultiply();
        *pixel = image::Rgba([color.red(), color.green(), color.blue(), color.alpha()]);
    }
    Some(image)
}

fn scale(image: &RgbaImage, factor: f64) -> RgbaImage {
    let width = ((f64::from(image.width()) * factor).round() as u32).max(1);
    let height = ((f64::from(image.height()) * factor).round() as u32).max(1);
    imageops::resize(image, width, height, imageops::FilterType::Lanczos3)
}

fn fit(image: &RgbaImage, size: u32) -> RgbaImage {
    scale(image, f64::from(size) / f64::from(image.width().max(image.height())))
}

fn place(image: &RgbaImage) -> RgbaImage {
    let image = if image.width() > SIZE || image.height() > SIZE { fit(image, SIZE) } else { image.clone() };
    let mut canvas = RgbaImage::new(SIZE, SIZE);
    let x = i64::from((SIZE - image.width()) / 2);
    let y = i64::from((SIZE - image.height()) / 2);
    imageops::overlay(&mut canvas, &image, x, y);
    canvas
}

/// The centered square `side` pixels wide, scaled to the key's size.
fn center_square(image: &RgbaImage, side: u32) -> RgbaImage {
    let side = side.clamp(1, image.width().min(image.height()));
    let cut = imageops::crop_imm(image, (image.width() - side) / 2, (image.height() - side) / 2, side, side).to_image();
    if side == SIZE { cut } else { imageops::resize(&cut, SIZE, SIZE, imageops::FilterType::Lanczos3) }
}

fn flatten(image: &RgbaImage, matte: u32) -> RgbImage {
    let back = [(matte >> 16) as u8, (matte >> 8) as u8, matte as u8];
    RgbImage::from_fn(image.width(), image.height(), |x, y| {
        let [red, green, blue, alpha] = image.get_pixel(x, y).0;
        let mix = |front: u8, back: u8| {
            ((u32::from(front) * u32::from(alpha) + u32::from(back) * (255 - u32::from(alpha)) + 127) / 255) as u8
        };
        Rgb([mix(red, back[0]), mix(green, back[1]), mix(blue, back[2])])
    })
}

pub fn encode(image: &RgbaImage) -> Vec<u8> {
    let mut bytes = Vec::new();
    image.write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png).expect("encoding PNG into memory cannot fail");
    bytes
}

fn encode_jpeg(image: &RgbImage) -> Vec<u8> {
    let mut bytes = Vec::new();
    JpegEncoder::new_with_quality(&mut bytes, JPEG_QUALITY)
        .encode_image(image)
        .expect("encoding JPEG into memory cannot fail");
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    use crate::{
        config::Color,
        keys::Hotkey,
        os::{Failure, InstalledApp, RunningApp},
    };

    struct Canvas;

    impl Os for Canvas {
        fn computer_name(&self) -> String {
            "Test".into()
        }
        fn can_post_events(&self) -> bool {
            true
        }
        fn hotkey(&self, _: Hotkey) -> Result<(), Failure> {
            Ok(())
        }
        fn text(&self, _: &str) -> Result<(), Failure> {
            Ok(())
        }
        fn media(&self, _: crate::config::MediaKey) -> Result<(), Failure> {
            Ok(())
        }
        fn shell(&self, command: &str) -> Command {
            Command::new(command)
        }
        fn open(&self, _: &str) -> Option<Command> {
            None
        }
        fn shortcut(&self, _: &str) -> Option<Command> {
            None
        }
        fn shortcuts(&self) -> Vec<String> {
            Vec::new()
        }
        fn emoji(&self, _: &str, size: u32) -> Option<RgbaImage> {
            Some(RgbaImage::from_pixel(size, size, image::Rgba([255, 0, 0, 255])))
        }
        // A blue rounded square in the middle of a transparent canvas, the way macOS draws app icons.
        fn app_icon(&self, _: &Path, size: u32) -> Option<RgbaImage> {
            let margin = (f64::from(size) * (1.0 - ICON_BODY) / 2.0).round() as u32;
            Some(RgbaImage::from_fn(size, size, |x, y| {
                let inside = (margin..size - margin).contains(&x) && (margin..size - margin).contains(&y);
                image::Rgba(if inside { [0, 0, 255, 255] } else { [0, 0, 0, 0] })
            }))
        }
        fn running_apps(&self) -> Vec<RunningApp> {
            Vec::new()
        }
        fn installed_apps(&self) -> Vec<InstalledApp> {
            Vec::new()
        }
    }

    fn button(icon: Icon, background: Option<u32>) -> Button {
        Button {
            id: "b".into(),
            slot: 0,
            title: String::new(),
            icon: Some(icon),
            background_color: background.map(Color),
            action: None,
            folder: None,
        }
    }

    fn decode(image: &Image) -> RgbaImage {
        image::load_from_memory(&image.data).unwrap().into_rgba8()
    }

    #[test]
    fn builtin_icons_sit_in_the_glyph_box_in_the_glyph_color() {
        let renderer = Renderer::new(Arc::new(Canvas));
        let white = renderer
            .image(&Source::of(&button(Icon::Builtin { name: "play".into() }, None), Path::new("/")).unwrap())
            .unwrap();
        let pixels = decode(&white);
        assert_eq!(pixels.dimensions(), (SIZE, SIZE));
        assert_eq!(pixels.get_pixel(5, 5)[3], 0);
        assert_eq!(pixels.get_pixel(SIZE - 5, SIZE - 5)[3], 0);
        assert_eq!(*pixels.get_pixel(SIZE / 2, SIZE / 2), image::Rgba([255, 255, 255, 255]));
        let opaque_rows: Vec<u32> = (0..SIZE).filter(|&y| (0..SIZE).any(|x| pixels.get_pixel(x, y)[3] > 0)).collect();
        assert!(*opaque_rows.first().unwrap() >= (SIZE - GLYPH) / 2);
        assert!(*opaque_rows.last().unwrap() < (SIZE + GLYPH) / 2);

        let yellow = renderer
            .image(&Source::of(&button(Icon::Builtin { name: "play".into() }, Some(0xFFCC00)), Path::new("/")).unwrap())
            .unwrap();
        assert_eq!(*decode(&yellow).get_pixel(SIZE / 2, SIZE / 2), image::Rgba([0, 0, 0, 255]));
        assert_ne!(white.id, yellow.id);
    }

    #[test]
    fn images_are_cached_and_served_by_id() {
        let renderer = Renderer::new(Arc::new(Canvas));
        let source = Source::Builtin { name: "camera".into(), color: 0xFFFFFF };
        let first = renderer.image(&source).unwrap();
        assert_eq!(renderer.image(&source).unwrap(), first);
        assert_eq!(first.id.len(), 32);
        assert_eq!(renderer.find(&first.id).unwrap(), first);
        renderer.refresh();
        assert_eq!(renderer.image(&source).unwrap().id, first.id);
        renderer.retain(&HashSet::new());
        assert!(renderer.find(&first.id).is_none());
    }

    fn near(pixel: &image::Rgba<u8>, rgb: [u8; 3]) -> bool {
        pixel.0[..3].iter().zip(rgb).all(|(got, want)| got.abs_diff(want) <= 8) && pixel[3] == 255
    }

    #[test]
    fn emoji_come_from_the_os_as_icons() {
        let renderer = Renderer::new(Arc::new(Canvas));
        let image = renderer.image(&Source::Emoji("🚀".into())).unwrap();
        assert_eq!(image.media_type, "image/png");
        let emoji = decode(&image);
        assert_eq!(emoji.get_pixel(SIZE / 2, SIZE / 2)[0], 255);
        assert_eq!(emoji.get_pixel(10, 10)[3], 0);
    }

    #[test]
    fn app_icons_are_cut_to_their_rounded_square() {
        let mut open = button(Icon::AppIcon, None);
        assert_eq!(Source::of(&open, Path::new("/")), None);
        open.action = Some(Action::Open { target: "https://example.com".into() });
        assert_eq!(Source::of(&open, Path::new("/")), None);
        open.action = Some(Action::Open { target: "/Applications/Safari.app".into() });
        let source = Source::of(&open, Path::new("/")).unwrap();
        assert_eq!(source, Source::AppIcon { path: "/Applications/Safari.app".into(), matte: KEY_COLOR });
        assert!(source.covers());

        let image = Renderer::new(Arc::new(Canvas)).image(&source).unwrap();
        assert_eq!(image.media_type, "image/jpeg");
        let icon = decode(&image);
        assert_eq!(icon.dimensions(), (SIZE, SIZE));
        // The square reaches every edge and corner, so no canvas or shadow is left around it.
        for (x, y) in [(0, 0), (SIZE - 1, 0), (SIZE / 2, SIZE - 1), (SIZE / 2, SIZE / 2)] {
            assert!(near(icon.get_pixel(x, y), [0, 0, 255]), "pixel {x},{y} is {:?}", icon.get_pixel(x, y));
        }
    }

    #[test]
    fn picture_files_keep_their_aspect_ratio_as_icons() {
        let directory = tempfile::tempdir().unwrap();
        RgbaImage::from_pixel(100, 50, image::Rgba([0, 200, 0, 255])).save(directory.path().join("wide.png")).unwrap();
        let renderer = Renderer::new(Arc::new(Canvas));
        let picture = button(Icon::Image { path: "wide.png".into(), fill: false }, None);
        let source = Source::of(&picture, directory.path()).unwrap();
        assert_eq!(source, Source::File { path: directory.path().join("wide.png"), cover: None });
        assert!(!source.covers());
        let image = renderer.image(&source).unwrap();
        assert_eq!(image.media_type, "image/png");
        let pixels = decode(&image);
        assert_eq!(pixels.get_pixel(SIZE / 2, SIZE / 2)[1], 200);
        assert_eq!(pixels.get_pixel(SIZE / 2, 10)[3], 0);
        assert_eq!(pixels.get_pixel(SIZE / 2, SIZE - 10)[3], 0);
        assert!(renderer.image(&Source::File { path: directory.path().join("missing.png"), cover: None }).is_none());
    }

    #[test]
    fn covering_pictures_keep_their_middle_on_the_key_color() {
        let directory = tempfile::tempdir().unwrap();
        // Blue, green and red thirds: covering a square key keeps the green middle.
        let wide = RgbaImage::from_fn(300, 100, |x, _| {
            image::Rgba(match x / 100 {
                0 => [0, 0, 255, 255],
                1 => [0, 255, 0, 255],
                _ => [255, 0, 0, 255],
            })
        });
        wide.save(directory.path().join("wide.png")).unwrap();
        RgbaImage::new(40, 40).save(directory.path().join("clear.png")).unwrap();
        let renderer = Renderer::new(Arc::new(Canvas));

        let source =
            Source::of(&button(Icon::Image { path: "wide.png".into(), fill: true }, None), directory.path()).unwrap();
        assert!(source.covers());
        let image = renderer.image(&source).unwrap();
        assert_eq!(image.media_type, "image/jpeg");
        let cover = decode(&image);
        assert_eq!(cover.dimensions(), (SIZE, SIZE));
        for (x, y) in [(4, 4), (SIZE - 5, SIZE / 2), (SIZE / 2, SIZE / 2)] {
            assert!(near(cover.get_pixel(x, y), [0, 255, 0]), "pixel {x},{y} is {:?}", cover.get_pixel(x, y));
        }

        let clear =
            Source::of(&button(Icon::Image { path: "clear.png".into(), fill: true }, Some(0x6E56CF)), directory.path())
                .unwrap();
        assert_eq!(clear, Source::File { path: directory.path().join("clear.png"), cover: Some(0x6E56CF) });
        assert!(near(decode(&renderer.image(&clear).unwrap()).get_pixel(SIZE / 2, SIZE / 2), [0x6E, 0x56, 0xCF]));
    }

    #[test]
    fn uploads_keep_enough_pixels_to_cover_a_key() {
        let large = encode(&RgbaImage::from_pixel(2048, 1024, image::Rgba([0, 0, 0, 255])));
        let (png, opaque) = normalize(&large).unwrap();
        let normalized = image::load_from_memory(&png).unwrap();
        assert_eq!((normalized.width(), normalized.height()), (SIZE * 2, SIZE));
        assert!(opaque);

        let small = encode(&RgbaImage::from_pixel(64, 32, image::Rgba([0, 0, 0, 128])));
        let (png, opaque) = normalize(&small).unwrap();
        assert_eq!(image::load_from_memory(&png).unwrap().width(), 64);
        assert!(!opaque);
        assert!(normalize(b"not an image").is_err());
    }
}
