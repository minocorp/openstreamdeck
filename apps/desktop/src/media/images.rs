use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Cursor,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicUsize, Ordering},
    },
    thread,
};

use bytes::Bytes;
use image::{
    DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits, Rgb, RgbImage, RgbaImage, codecs::jpeg::JpegEncoder,
    imageops, metadata::Orientation,
};
use resvg::{tiny_skia, usvg};
use sha2::{Digest, Sha256};

use crate::{
    core::{
        app::for_each_button,
        config::{Action, Config, Icon},
        fs::{expand_home, is_safe_relative_path, is_url},
    },
    media::{contrast, face::Face, icons},
    os::Os,
};

/// Pixels on each side of every image sent to phones: sharp on a large iPad key.
pub const SIZE: u32 = 512;
pub const GLYPH: u32 = 320;
pub const EMOJI: u32 = 368;
/// DeckColor.key on the phone, put behind the transparent parts of an image that covers a key.
pub const KEY_COLOR: u32 = 0x1F1F1F;
const JPEG_QUALITY: u8 = 85;
const MAX_DECODE_SIDE: u32 = 8192;
const MAX_DECODE_ALLOC: u64 = 64 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Source {
    Builtin {
        name: String,
        color: u32,
    },
    Emoji(String),
    /// An app's icon. Whether it fills the key or sits centered depends on the OS icon shape.
    AppIcon {
        target: String,
        matte: u32,
    },
    /// A picture file. `cover` holds the color behind it when it covers the key.
    File {
        path: PathBuf,
        cover: Option<u32>,
    },
}

impl Source {
    pub fn of(face: &Face, action: Option<&Action>, root: &Path) -> Option<Source> {
        let matte = face.background_color.map_or(KEY_COLOR, |color| color.0);
        match face.icon.as_ref()? {
            Icon::Builtin { name } => Some(Source::Builtin {
                name: name.clone(),
                color: contrast::glyph_color(face.background_color.map(|color| color.0)),
            }),
            Icon::Emoji { value } => Some(Source::Emoji(value.clone())),
            Icon::AppIcon => match action {
                Some(Action::Open { target }) if !target.is_empty() && !is_url(target) => {
                    Some(Source::AppIcon { target: expand_home(target).to_string_lossy().into_owned(), matte })
                }
                _ => None,
            },
            Icon::Image { path, fill } => {
                if !is_safe_relative_path(path) {
                    return None;
                }
                Some(Source::File { path: root.join(path), cover: fill.then_some(matte) })
            }
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Image {
    pub id: String,
    pub data: Bytes,
    pub media_type: &'static str,
    pub covers: bool,
}

pub struct Renderer {
    os: Arc<dyn Os>,
    cache: Mutex<HashMap<Source, Image>>,
    /// Held while a batch renders, so that another one waiting for the same images finds them done.
    batch: Mutex<()>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Renderer {
    pub fn new(os: Arc<dyn Os>) -> Renderer {
        Renderer { os, cache: Mutex::default(), batch: Mutex::default() }
    }

    /// The images of `sources`, rendered on every core. A source that cannot be drawn has none.
    pub fn images(&self, sources: &HashSet<Source>) -> HashMap<Source, Image> {
        let _batch = lock(&self.batch);
        let sources: Vec<&Source> = sources.iter().collect();
        let next = AtomicUsize::new(0);
        let found = Mutex::new(HashMap::new());
        let workers = thread::available_parallelism().map_or(1, usize::from).min(sources.len());
        thread::scope(|scope| {
            for _ in 0..workers {
                scope.spawn(|| {
                    while let Some(&source) = sources.get(next.fetch_add(1, Ordering::Relaxed)) {
                        if let Some(image) = self.image(source) {
                            lock(&found).insert(source.clone(), image);
                        }
                    }
                });
            }
        });
        found.into_inner().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn image(&self, source: &Source) -> Option<Image> {
        if let Some(cached) = lock(&self.cache).get(source) {
            return Some(cached.clone());
        }
        // Only cache successful renders so transient missing files or app icon lookups recover automatically.
        let image = render(source, self.os.as_ref()).map(|pixels| {
            let (data, media_type, covers) = match pixels {
                Pixels::Icon(icon) => (encode(&icon), "image/png", false),
                Pixels::Cover(cover) => (encode_jpeg(&cover), "image/jpeg", true),
            };
            Image { id: content_id(&data), data: Bytes::from(data), media_type, covers }
        })?;
        lock(&self.cache).insert(source.clone(), image.clone());
        Some(image)
    }

    pub fn find(&self, id: &str) -> Option<Image> {
        lock(&self.cache).values().find(|image| image.id == id).cloned()
    }

    pub fn retain(&self, sources: &HashSet<Source>) {
        lock(&self.cache).retain(|source, _| sources.contains(source));
    }
}

pub fn content_id(bytes: &[u8]) -> String {
    hex::encode(&Sha256::digest(bytes)[..16])
}

/// Removes uploaded pictures the config does not use. Only for startup: until then, undo can bring a key back.
pub fn gc_unused_images(images_dir: &Path, config: &Config) {
    let mut used = HashSet::new();
    for_each_button(config, &mut |button| {
        if let Some(Icon::Image { path, .. }) = &button.icon {
            used.extend(Path::new(path).file_name().and_then(|name| name.to_str()));
        }
    });
    let Ok(entries) = fs::read_dir(images_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() && path.file_name().and_then(|name| name.to_str()).is_some_and(|name| !used.contains(name)) {
            let _ = fs::remove_file(path);
        }
    }
}

fn decode_limits() -> Limits {
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_DECODE_SIDE);
    limits.max_image_height = Some(MAX_DECODE_SIDE);
    limits.max_alloc = Some(MAX_DECODE_ALLOC);
    limits
}

fn decode_oriented(bytes: &[u8]) -> image::ImageResult<RgbaImage> {
    let mut reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    reader.limits(decode_limits());
    let mut decoder = reader.into_decoder()?;
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let mut dynamic = DynamicImage::from_decoder(decoder)?;
    dynamic.apply_orientation(orientation);
    Ok(dynamic.into_rgba8())
}

/// An uploaded picture as PNG, oriented per EXIF and scaled so its short side is no longer than needed to cover a key.
pub fn normalize(bytes: &[u8]) -> image::ImageResult<(Vec<u8>, bool)> {
    let picture = decode_oriented(bytes)?;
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
        Source::AppIcon { target, matte } => {
            let icon = os.key_app_icon(target, SIZE)?;
            if icon.image.width() == 0 || icon.image.height() == 0 {
                return None;
            }
            Some(if icon.covers {
                let short = icon.image.width().min(icon.image.height());
                Pixels::Cover(flatten(&center_square(&icon.image, short), *matte))
            } else {
                Pixels::Icon(place(&fit(&icon.image, EMOJI)))
            })
        }
        Source::File { path, cover } => {
            let bytes = fs::read(path).ok()?;
            let picture = decode_oriented(&bytes).ok()?;
            if picture.width() == 0 || picture.height() == 0 {
                return None;
            }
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
    let longest = image.width().max(image.height());
    if longest == 0 {
        return RgbaImage::new(1, 1);
    }
    scale(image, f64::from(size) / f64::from(longest))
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
        core::{
            config::{Button, Color, MediaKey},
            keys::Hotkey,
        },
        host::i18n::Lang,
        os::{AppIcon, Failure, InstalledApp, Platform, RunningApp},
    };

    fn source_of(button: &Button, root: &Path) -> Option<Source> {
        Source::of(&Face::of(button, Lang::En, Platform::Macos, false), button.action.as_ref(), root)
    }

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
        fn media(&self, _: MediaKey) -> Result<(), Failure> {
            Ok(())
        }
        fn shell(&self, command: &str) -> Command {
            Command::new(command)
        }
        fn open(&self, _: &str) -> Result<(), Failure> {
            Err(Failure::Unsupported)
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
        fn app_icon(&self, _: &str, size: u32) -> Option<RgbaImage> {
            Some(RgbaImage::from_pixel(size, size, image::Rgba([0, 0, 255, 255])))
        }
        fn key_app_icon(&self, target: &str, size: u32) -> Option<AppIcon> {
            Some(AppIcon {
                image: RgbaImage::from_pixel(size, size, image::Rgba([0, 0, 255, 255])),
                covers: target.ends_with(".app"),
            })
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
            .image(&source_of(&button(Icon::Builtin { name: "play".into() }, None), Path::new("/")).unwrap())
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
            .image(&source_of(&button(Icon::Builtin { name: "play".into() }, Some(0xFFCC00)), Path::new("/")).unwrap())
            .unwrap();
        assert_eq!(*decode(&yellow).get_pixel(SIZE / 2, SIZE / 2), image::Rgba([0, 0, 0, 255]));
        assert_ne!(white.id, yellow.id);
    }

    #[test]
    fn images_are_cached_and_served_by_id_without_caching_missing_files() {
        let directory = tempfile::tempdir().unwrap();
        let renderer = Renderer::new(Arc::new(Canvas));
        let source = Source::Builtin { name: "camera".into(), color: 0xFFFFFF };
        let first = renderer.image(&source).unwrap();
        assert_eq!(renderer.image(&source).unwrap(), first);
        assert_eq!(first.id.len(), 32);
        assert_eq!(renderer.find(&first.id).unwrap(), first);
        renderer.retain(&HashSet::new());
        assert!(renderer.find(&first.id).is_none());
        assert_eq!(renderer.image(&source).unwrap().id, first.id);

        // Missing files should not be permanently cached as None.
        let file = directory.path().join("later.png");
        let file_source = Source::File { path: file.clone(), cover: None };
        assert!(renderer.image(&file_source).is_none());
        RgbaImage::from_pixel(32, 32, image::Rgba([0, 200, 0, 255])).save(&file).unwrap();
        assert!(renderer.image(&file_source).is_some());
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
    fn app_icons_cover_or_center_according_to_the_os() {
        let mut open = button(Icon::AppIcon, None);
        assert_eq!(source_of(&open, Path::new("/")), None);
        open.action = Some(Action::Open { target: "https://example.com".into() });
        assert_eq!(source_of(&open, Path::new("/")), None);
        open.action = Some(Action::Open { target: "/Applications/Safari.app".into() });
        let source = source_of(&open, Path::new("/")).unwrap();
        assert_eq!(source, Source::AppIcon { target: "/Applications/Safari.app".into(), matte: KEY_COLOR });

        let image = Renderer::new(Arc::new(Canvas)).image(&source).unwrap();
        assert!(image.covers);
        assert_eq!(image.media_type, "image/jpeg");
        let icon = decode(&image);
        assert_eq!(icon.dimensions(), (SIZE, SIZE));
        for (x, y) in [(0, 0), (SIZE - 1, 0), (SIZE / 2, SIZE - 1), (SIZE / 2, SIZE / 2)] {
            assert!(near(icon.get_pixel(x, y), [0, 0, 255]), "pixel {x},{y} is {:?}", icon.get_pixel(x, y));
        }

        open.action = Some(Action::Open { target: r"shell:AppsFolder\Some.App!App".into() });
        assert_eq!(
            source_of(&open, Path::new("/")),
            Some(Source::AppIcon { target: r"shell:AppsFolder\Some.App!App".into(), matte: KEY_COLOR })
        );

        open.action = Some(Action::Open { target: r"C:\Apps\Code.exe".into() });
        let windows_icon = Renderer::new(Arc::new(Canvas)).image(&source_of(&open, Path::new("/")).unwrap()).unwrap();
        assert!(!windows_icon.covers);
        assert_eq!(windows_icon.media_type, "image/png");
        let pixels = decode(&windows_icon);
        assert_eq!(pixels.get_pixel(10, 10)[3], 0);
        assert_eq!(pixels.get_pixel(SIZE / 2, SIZE / 2)[2], 255);
    }

    #[test]
    fn picture_files_keep_their_aspect_ratio_as_icons_and_reject_traversal() {
        let directory = tempfile::tempdir().unwrap();
        RgbaImage::from_pixel(100, 50, image::Rgba([0, 200, 0, 255])).save(directory.path().join("wide.png")).unwrap();
        let renderer = Renderer::new(Arc::new(Canvas));
        let picture = button(Icon::Image { path: "wide.png".into(), fill: false }, None);
        let source = source_of(&picture, directory.path()).unwrap();
        assert_eq!(source, Source::File { path: directory.path().join("wide.png"), cover: None });
        let image = renderer.image(&source).unwrap();
        assert!(!image.covers);
        assert_eq!(image.media_type, "image/png");
        let pixels = decode(&image);
        assert_eq!(pixels.get_pixel(SIZE / 2, SIZE / 2)[1], 200);
        assert_eq!(pixels.get_pixel(SIZE / 2, 10)[3], 0);
        assert_eq!(pixels.get_pixel(SIZE / 2, SIZE - 10)[3], 0);
        assert!(renderer.image(&Source::File { path: directory.path().join("missing.png"), cover: None }).is_none());
        assert!(
            source_of(&button(Icon::Image { path: "../escape.png".into(), fill: false }, None), directory.path())
                .is_none()
        );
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
            source_of(&button(Icon::Image { path: "wide.png".into(), fill: true }, None), directory.path()).unwrap();
        let image = renderer.image(&source).unwrap();
        assert!(image.covers);
        assert_eq!(image.media_type, "image/jpeg");
        let cover = decode(&image);
        assert_eq!(cover.dimensions(), (SIZE, SIZE));
        for (x, y) in [(4, 4), (SIZE - 5, SIZE / 2), (SIZE / 2, SIZE / 2)] {
            assert!(near(cover.get_pixel(x, y), [0, 255, 0]), "pixel {x},{y} is {:?}", cover.get_pixel(x, y));
        }

        let clear =
            source_of(&button(Icon::Image { path: "clear.png".into(), fill: true }, Some(0x6E56CF)), directory.path())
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
