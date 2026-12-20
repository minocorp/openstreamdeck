use std::{
    collections::{HashMap, HashSet},
    io::Cursor,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use bytes::Bytes;
use image::{ImageFormat, ImageReader, RgbaImage, imageops};
use resvg::{tiny_skia, usvg};
use sha2::{Digest, Sha256};

use crate::{
    config::{Action, Button, Icon, expand_home, is_url},
    contrast, icons,
    os::Os,
};

pub const SIZE: u32 = 320;
pub const GLYPH: u32 = 200;
pub const EMOJI: u32 = 230;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Source {
    Builtin { name: String, color: u32 },
    Emoji(String),
    AppIcon(PathBuf),
    File(PathBuf),
}

impl Source {
    pub fn of(button: &Button, root: &Path) -> Option<Source> {
        match button.icon.as_ref()? {
            Icon::Builtin { name } => Some(Source::Builtin {
                name: name.clone(),
                color: contrast::glyph_color(button.background_color.map(|color| color.0)),
            }),
            Icon::Emoji { value } => Some(Source::Emoji(value.clone())),
            Icon::AppIcon => match &button.action {
                Some(Action::Open { target }) if !is_url(target) => Some(Source::AppIcon(expand_home(target))),
                _ => None,
            },
            Icon::Image { path } => {
                let path = expand_home(path);
                Some(Source::File(if path.is_absolute() { path } else { root.join(path) }))
            }
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Image {
    pub id: String,
    pub png: Bytes,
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
            let png = Bytes::from(encode(&pixels));
            Image { id: content_id(&png), png }
        });
        self.cache.lock().unwrap().insert(source.clone(), image.clone());
        image
    }

    pub fn png(&self, id: &str) -> Option<Bytes> {
        self.cache.lock().unwrap().values().flatten().find(|image| image.id == id).map(|image| image.png.clone())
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

pub fn normalize(bytes: &[u8]) -> image::ImageResult<Vec<u8>> {
    let picture = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?.decode()?.into_rgba8();
    let picture = if picture.width() > SIZE || picture.height() > SIZE { fit(&picture, SIZE) } else { picture };
    Ok(encode(&picture))
}

fn render(source: &Source, os: &dyn Os) -> Option<RgbaImage> {
    match source {
        Source::Builtin { name, color } => builtin(name, *color),
        Source::Emoji(text) => os.emoji(text, EMOJI).map(|emoji| place(&emoji)),
        Source::AppIcon(path) => os.app_icon(path, SIZE).map(|icon| place(&icon)),
        Source::File(path) => image::open(path).ok().map(|picture| place(&fit(&picture.into_rgba8(), SIZE))),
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

fn fit(image: &RgbaImage, size: u32) -> RgbaImage {
    let (width, height) = image.dimensions();
    let scale = f64::from(size) / f64::from(width.max(height));
    let width = ((f64::from(width) * scale).round() as u32).max(1);
    let height = ((f64::from(height) * scale).round() as u32).max(1);
    imageops::resize(image, width, height, imageops::FilterType::Lanczos3)
}

fn place(image: &RgbaImage) -> RgbaImage {
    let image = if image.width() > SIZE || image.height() > SIZE { fit(image, SIZE) } else { image.clone() };
    let mut canvas = RgbaImage::new(SIZE, SIZE);
    let x = i64::from((SIZE - image.width()) / 2);
    let y = i64::from((SIZE - image.height()) / 2);
    imageops::overlay(&mut canvas, &image, x, y);
    canvas
}

pub fn encode(image: &RgbaImage) -> Vec<u8> {
    let mut bytes = Vec::new();
    image.write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png).expect("encoding PNG into memory cannot fail");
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
        fn app_icon(&self, _: &Path, size: u32) -> Option<RgbaImage> {
            Some(RgbaImage::from_pixel(size, size, image::Rgba([0, 0, 255, 255])))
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
        image::load_from_memory(&image.png).unwrap().into_rgba8()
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
        assert_eq!(renderer.png(&first.id).unwrap(), first.png);
        renderer.refresh();
        assert_eq!(renderer.image(&source).unwrap().id, first.id);
        renderer.retain(&HashSet::new());
        assert!(renderer.png(&first.id).is_none());
    }

    #[test]
    fn emoji_and_app_icons_come_from_the_os() {
        let renderer = Renderer::new(Arc::new(Canvas));
        let emoji = decode(&renderer.image(&Source::Emoji("🚀".into())).unwrap());
        assert_eq!(emoji.get_pixel(SIZE / 2, SIZE / 2)[0], 255);
        assert_eq!(emoji.get_pixel(10, 10)[3], 0);

        let mut open = button(Icon::AppIcon, None);
        assert_eq!(Source::of(&open, Path::new("/")), None);
        open.action = Some(Action::Open { target: "https://example.com".into() });
        assert_eq!(Source::of(&open, Path::new("/")), None);
        open.action = Some(Action::Open { target: "/Applications/Safari.app".into() });
        let icon = decode(&renderer.image(&Source::of(&open, Path::new("/")).unwrap()).unwrap());
        assert_eq!(icon.get_pixel(0, 0)[2], 255);
    }

    #[test]
    fn picture_files_keep_their_aspect_ratio() {
        let directory = tempfile::tempdir().unwrap();
        RgbaImage::from_pixel(100, 50, image::Rgba([0, 200, 0, 255])).save(directory.path().join("wide.png")).unwrap();
        let renderer = Renderer::new(Arc::new(Canvas));
        let source = Source::of(&button(Icon::Image { path: "wide.png".into() }, None), directory.path()).unwrap();
        assert_eq!(source, Source::File(directory.path().join("wide.png")));
        let large = encode(&RgbaImage::from_pixel(1000, 500, image::Rgba([0, 0, 0, 255])));
        let normalized = image::load_from_memory(&normalize(&large).unwrap()).unwrap();
        assert_eq!((normalized.width(), normalized.height()), (SIZE, SIZE / 2));
        assert!(normalize(b"not an image").is_err());
        let picture = decode(&renderer.image(&source).unwrap());
        assert_eq!(picture.get_pixel(SIZE / 2, SIZE / 2)[1], 200);
        assert_eq!(picture.get_pixel(SIZE / 2, 10)[3], 0);
        assert_eq!(picture.get_pixel(SIZE / 2, SIZE - 10)[3], 0);
        assert!(renderer.image(&Source::File(directory.path().join("missing.png"))).is_none());
    }
}
