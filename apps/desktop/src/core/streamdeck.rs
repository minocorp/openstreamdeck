use std::{
    collections::{BTreeMap, HashMap, HashSet},
    io::{Cursor, Read},
    path::{Component, Path, PathBuf},
};

use anyhow::{Context, bail};
use serde::Deserialize;
use zip::ZipArchive;

use crate::{
    core::{
        config::{Action, Button, Folder, Grid, Icon, MediaKey, Page, Profile},
        keys::{Hotkey, Key, Modifiers},
    },
    media::images,
};

const MAX_ARCHIVE_BYTES: usize = 32 * 1024 * 1024;
const MAX_ENTRIES: usize = 500;
const MAX_JSON_BYTES: u64 = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES: u64 = 8 * 1024 * 1024;
const MAX_TOTAL_DECOMPRESSED: u64 = 32 * 1024 * 1024;
const MAX_FOLDER_DEPTH: usize = 8;

pub struct ParsedStreamDeck {
    pub profile: Profile,
    pub grid: Grid,
    pub images: BTreeMap<String, Vec<u8>>,
    pub imported_keys: usize,
    pub skipped_actions: usize,
    pub skipped_dials: usize,
}

#[derive(Deserialize)]
struct RootManifest {
    #[serde(rename = "Name", default)]
    name: String,
    #[serde(rename = "Device")]
    device: Option<DeviceInfo>,
    #[serde(rename = "Pages")]
    pages: Option<PagesRef>,
    #[serde(rename = "Controllers")]
    controllers: Option<Vec<Controller>>,
    #[serde(rename = "Actions")]
    actions: Option<HashMap<String, SdAction>>,
}

#[derive(Deserialize)]
struct DeviceInfo {
    #[serde(rename = "Model", default)]
    model: String,
}

#[derive(Deserialize)]
struct PagesRef {
    #[serde(rename = "Current", default)]
    current: String,
    #[serde(rename = "Pages", default)]
    pages: Vec<String>,
}

#[derive(Deserialize)]
struct PageManifest {
    #[serde(rename = "Controllers")]
    controllers: Option<Vec<Controller>>,
    #[serde(rename = "Actions")]
    actions: Option<HashMap<String, SdAction>>,
}

#[derive(Deserialize)]
struct Controller {
    #[serde(rename = "Type", default)]
    kind: String,
    #[serde(rename = "Actions")]
    actions: Option<HashMap<String, SdAction>>,
}

#[derive(Deserialize)]
struct SdAction {
    #[serde(rename = "UUID", default)]
    uuid: String,
    #[serde(rename = "Name", default)]
    name: String,
    #[serde(rename = "Settings", default)]
    settings: serde_json::Value,
    #[serde(rename = "States", default)]
    states: Vec<SdState>,
}

#[derive(Deserialize)]
struct SdState {
    #[serde(rename = "Title", default)]
    title: String,
    #[serde(rename = "Image", default)]
    image: String,
}

struct ArchiveReader<'a> {
    archive: ZipArchive<Cursor<&'a [u8]>>,
    by_lower: HashMap<String, usize>,
    total_read: u64,
}

impl<'a> ArchiveReader<'a> {
    fn open(bytes: &'a [u8]) -> anyhow::Result<Self> {
        if bytes.len() > MAX_ARCHIVE_BYTES {
            bail!("profile archive is larger than 32 MB");
        }
        let mut archive = ZipArchive::new(Cursor::new(bytes)).context("not a valid zip archive")?;
        if archive.len() > MAX_ENTRIES {
            bail!("profile archive has too many entries");
        }
        let mut by_lower = HashMap::new();
        for index in 0..archive.len() {
            let entry = archive.by_index(index)?;
            if entry.is_dir() {
                continue;
            }
            let Some(enclosed) = entry.enclosed_name() else {
                continue;
            };
            let normalized = normalize_zip_path(&enclosed);
            if !normalized.is_empty() {
                by_lower.insert(normalized.to_ascii_lowercase(), index);
            }
        }
        Ok(Self { archive, by_lower, total_read: 0 })
    }

    fn read_capped(&mut self, path: &str, max_entry: u64) -> anyhow::Result<Option<Vec<u8>>> {
        let key = path.trim_start_matches('/').replace('\\', "/").to_ascii_lowercase();
        let Some(&index) = self.by_lower.get(&key) else {
            return Ok(None);
        };
        let remaining = MAX_TOTAL_DECOMPRESSED.saturating_sub(self.total_read);
        let budget = max_entry.min(remaining);
        if budget == 0 {
            bail!("profile archive exceeds decompressed size limit");
        }
        let entry = self.archive.by_index(index)?;
        let mut buf = Vec::new();
        let read = entry.take(budget + 1).read_to_end(&mut buf)?;
        if read as u64 > budget {
            bail!("profile archive entry exceeds size limit");
        }
        self.total_read = self.total_read.saturating_add(read as u64);
        Ok(Some(buf))
    }

    fn find_root_manifest(&self) -> Option<(String, String)> {
        // Look for `<folder>.sdProfile/manifest.json` or top-level `manifest.json`.
        let mut candidates: Vec<&String> = self
            .by_lower
            .keys()
            .filter(|path| {
                *path == "manifest.json" || (path.ends_with("/manifest.json") && path.matches('/').count() == 1)
            })
            .collect();
        candidates.sort();
        let chosen = candidates.first()?;
        let base = chosen.strip_suffix("/manifest.json").unwrap_or("").to_owned();
        Some((base, (*chosen).clone()))
    }
}

fn normalize_zip_path(path: &Path) -> String {
    let mut parts = Vec::new();
    for component in path.components() {
        if let Component::Normal(segment) = component {
            parts.push(segment.to_string_lossy().into_owned());
        }
    }
    parts.join("/")
}

pub fn parse(bytes: &[u8]) -> anyhow::Result<ParsedStreamDeck> {
    let mut reader = ArchiveReader::open(bytes)?;
    let Some((root_dir, manifest_path)) = reader.find_root_manifest() else {
        bail!("missing manifest.json in streamDeckProfile");
    };
    let manifest_bytes = reader.read_capped(&manifest_path, MAX_JSON_BYTES)?.context("missing root manifest")?;
    let root: RootManifest = serde_json::from_slice(&manifest_bytes).context("invalid Stream Deck manifest")?;

    let model = root.device.as_ref().map(|device| device.model.as_str()).unwrap_or("");
    let mut grid = grid_for_model(model);
    let mut state = ParseState {
        root_dir,
        images: BTreeMap::new(),
        next_button: 1,
        next_image: 1,
        imported_keys: 0,
        skipped_actions: 0,
        skipped_dials: 0,
        max_col: 0,
        max_row: 0,
    };

    let page_ids = collect_page_ids(&root);
    let mut pages = Vec::new();
    let mut visited = HashSet::new();

    if !page_ids.is_empty() {
        for page_id in page_ids {
            if let Some(page) = parse_page_uuid(&mut reader, &mut state, &page_id, 0, false, &mut visited)? {
                pages.push(page);
            }
        }
    } else if let Some(controllers) = root.controllers {
        let root_dir = state.root_dir.clone();
        pages.push(parse_controllers(&mut reader, &mut state, &root_dir, controllers, grid, 0, false, &mut visited)?);
    } else if let Some(actions) = root.actions {
        let root_dir = state.root_dir.clone();
        pages.push(parse_action_map(&mut reader, &mut state, &root_dir, actions, grid, 0, false, &mut visited)?);
    }

    if grid.columns < state.max_col + 1 || grid.rows < state.max_row + 1 {
        grid = Grid {
            columns: (state.max_col + 1).clamp(*Grid::SIDES.start(), *Grid::SIDES.end()),
            rows: (state.max_row + 1).clamp(*Grid::SIDES.start(), *Grid::SIDES.end()),
        };
    }

    if pages.is_empty() {
        pages.push(Page::default());
    }

    let name = if root.name.trim().is_empty() { "Imported Profile".into() } else { root.name.trim().to_owned() };
    let profile = Profile { id: "p_sd_import".into(), name, grid: Some(grid), auto_switch: None, pages };

    Ok(ParsedStreamDeck {
        profile,
        grid,
        images: state.images,
        imported_keys: state.imported_keys,
        skipped_actions: state.skipped_actions,
        skipped_dials: state.skipped_dials,
    })
}

struct ParseState {
    root_dir: String,
    images: BTreeMap<String, Vec<u8>>,
    next_button: usize,
    next_image: usize,
    imported_keys: usize,
    skipped_actions: usize,
    skipped_dials: usize,
    max_col: u8,
    max_row: u8,
}

impl ParseState {
    fn next_button_id(&mut self) -> String {
        let id = format!("b_sd_{}", self.next_button);
        self.next_button += 1;
        id
    }

    fn store_image(&mut self, bytes: &[u8]) -> Option<(String, bool)> {
        let (png, opaque) = images::normalize(bytes).ok()?;
        let key = format!("sd_{}.png", self.next_image);
        self.next_image += 1;
        self.images.insert(key.clone(), png);
        Some((key, opaque))
    }
}

fn collect_page_ids(root: &RootManifest) -> Vec<String> {
    let Some(pages) = &root.pages else {
        return Vec::new();
    };
    let mut ids = Vec::new();
    if !pages.current.is_empty() {
        ids.push(pages.current.clone());
    }
    for id in &pages.pages {
        if !id.is_empty() && !ids.iter().any(|existing| existing.eq_ignore_ascii_case(id)) {
            ids.push(id.clone());
        }
    }
    ids
}

fn join_zip(base: &str, rel: &str) -> String {
    let rel = rel.trim_start_matches('/').replace('\\', "/");
    if base.is_empty() { rel } else { format!("{base}/{rel}") }
}

fn parse_page_uuid(
    reader: &mut ArchiveReader<'_>,
    state: &mut ParseState,
    page_uuid: &str,
    depth: usize,
    is_folder: bool,
    visited: &mut HashSet<String>,
) -> anyhow::Result<Option<Page>> {
    if depth > MAX_FOLDER_DEPTH {
        return Ok(None);
    }
    let key = page_uuid.to_ascii_lowercase();
    if !visited.insert(key.clone()) {
        return Ok(None);
    }
    let page_dir = join_zip(&state.root_dir, &format!("Profiles/{page_uuid}"));
    let manifest_path = join_zip(&page_dir, "manifest.json");
    let Some(bytes) = reader.read_capped(&manifest_path, MAX_JSON_BYTES)? else {
        visited.remove(&key);
        return Ok(None);
    };
    let manifest: PageManifest = serde_json::from_slice(&bytes).context("invalid Stream Deck page manifest")?;
    let default_grid = Grid::default();
    let page = if let Some(controllers) = manifest.controllers {
        parse_controllers(reader, state, &page_dir, controllers, default_grid, depth, is_folder, visited)?
    } else if let Some(actions) = manifest.actions {
        parse_action_map(reader, state, &page_dir, actions, default_grid, depth, is_folder, visited)?
    } else {
        Page::default()
    };
    visited.remove(&key);
    Ok(Some(page))
}

#[allow(clippy::too_many_arguments)]
fn parse_controllers(
    reader: &mut ArchiveReader<'_>,
    state: &mut ParseState,
    page_dir: &str,
    controllers: Vec<Controller>,
    grid: Grid,
    depth: usize,
    is_folder: bool,
    visited: &mut HashSet<String>,
) -> anyhow::Result<Page> {
    let mut keypad_actions = HashMap::new();
    for controller in controllers {
        if controller.kind.eq_ignore_ascii_case("encoder") {
            state.skipped_dials += controller.actions.map_or(0, |actions| actions.len());
            continue;
        }
        if let Some(actions) = controller.actions {
            keypad_actions.extend(actions);
        }
    }
    parse_action_map(reader, state, page_dir, keypad_actions, grid, depth, is_folder, visited)
}

#[allow(clippy::too_many_arguments)]
fn parse_action_map(
    reader: &mut ArchiveReader<'_>,
    state: &mut ParseState,
    page_dir: &str,
    actions: HashMap<String, SdAction>,
    grid: Grid,
    depth: usize,
    is_folder: bool,
    visited: &mut HashSet<String>,
) -> anyhow::Result<Page> {
    let mut entries: Vec<((u8, u8), SdAction)> =
        actions.into_iter().filter_map(|(coord, action)| parse_coord(&coord).map(|pos| (pos, action))).collect();
    entries.sort_by_key(|((col, row), _)| (*row, *col));

    let max_col = entries.iter().map(|((col, _), _)| *col).max().unwrap_or(0);
    let max_row = entries.iter().map(|((_, row), _)| *row).max().unwrap_or(0);
    state.max_col = state.max_col.max(max_col);
    state.max_row = state.max_row.max(max_row);

    let cols = grid.columns.max(max_col + 1).clamp(*Grid::SIDES.start(), *Grid::SIDES.end());
    let rows = grid.rows.max(max_row + 1).clamp(*Grid::SIDES.start(), *Grid::SIDES.end());
    let cells = usize::from(cols) * usize::from(rows);
    let first_slot: u8 = if is_folder { 1 } else { 0 };

    let mut used = HashSet::new();
    let mut buttons = Vec::new();
    for ((col, row), sd_action) in entries {
        if sd_action.uuid == "com.elgato.streamdeck.profile.backtoparent" {
            continue;
        }
        let raw_slot = usize::from(row) * usize::from(cols) + usize::from(col);
        let slot = if raw_slot >= usize::from(first_slot) && raw_slot < cells && !used.contains(&(raw_slot as u8)) {
            raw_slot as u8
        } else {
            let Some(free) = (first_slot..(cells.min(u8::MAX as usize) as u8)).find(|s| !used.contains(s)) else {
                continue;
            };
            free
        };
        used.insert(slot);

        let title = sd_action
            .states
            .first()
            .map(|s| s.title.trim())
            .filter(|t| !t.is_empty())
            .or_else(|| {
                let name = sd_action.name.trim();
                (!name.is_empty()).then_some(name)
            })
            .unwrap_or("")
            .to_owned();

        let icon = load_state_icon(reader, state, page_dir, &sd_action);
        let mut action = None;
        let mut folder = None;

        if sd_action.uuid == "com.elgato.streamdeck.profile.openchild" {
            if let Some(child_uuid) = sd_action.settings.get("ProfileUUID").and_then(|v| v.as_str())
                && let Some(child_page) = parse_page_uuid(reader, state, child_uuid, depth + 1, true, visited)?
            {
                folder = Some(Folder { pages: vec![child_page] });
            } else {
                folder = Some(Folder { pages: vec![Page::default()] });
            }
        } else {
            match convert_action(&sd_action) {
                Some(converted) => action = Some(converted),
                None => state.skipped_actions += 1,
            }
        }

        state.imported_keys += 1;
        buttons.push(Button { id: state.next_button_id(), slot, title, icon, background_color: None, action, folder });
    }

    buttons.sort_by_key(|button| button.slot);
    Ok(Page { buttons })
}

fn load_state_icon(
    reader: &mut ArchiveReader<'_>,
    state: &mut ParseState,
    page_dir: &str,
    action: &SdAction,
) -> Option<Icon> {
    let image_ref = action.states.first()?.image.trim();
    if image_ref.is_empty() {
        return None;
    }
    let rel = image_ref.trim_start_matches('/').replace('\\', "/");
    let candidates = [
        join_zip(page_dir, &rel),
        join_zip(page_dir, &format!("Images/{rel}")),
        join_zip(&state.root_dir, &rel),
        join_zip(&state.root_dir, &format!("Images/{rel}")),
    ];
    for candidate in candidates {
        if let Ok(Some(bytes)) = reader.read_capped(&candidate, MAX_IMAGE_BYTES)
            && let Some((key, opaque)) = state.store_image(&bytes)
        {
            return Some(Icon::Image { path: key, fill: opaque });
        }
    }
    None
}

fn parse_coord(coord: &str) -> Option<(u8, u8)> {
    let (col, row) = coord.split_once(',')?;
    Some((col.trim().parse().ok()?, row.trim().parse().ok()?))
}

fn grid_for_model(model: &str) -> Grid {
    let upper = model.to_ascii_uppercase();
    if upper.contains("MINI") || upper.starts_with("20GAI") {
        Grid { columns: 3, rows: 2 }
    } else if upper.contains("XL") || upper.starts_with("20GAT") {
        Grid { columns: 8, rows: 4 }
    } else if upper.contains("PLUS")
        || upper.contains("NEO")
        || upper.starts_with("20GBD")
        || upper.starts_with("20GBJ")
    {
        Grid { columns: 4, rows: 2 }
    } else {
        Grid { columns: 5, rows: 3 }
    }
}

fn convert_action(sd: &SdAction) -> Option<Action> {
    match sd.uuid.as_str() {
        "com.elgato.streamdeck.system.hotkey" => {
            let hotkeys = sd.settings.get("Hotkeys")?.as_array()?;
            let first = hotkeys.iter().find(|entry| {
                entry.get("VKeyCode").and_then(|v| v.as_i64()).unwrap_or(-1) >= 0
                    || entry.get("NativeCode").and_then(|v| v.as_i64()).unwrap_or(-1) >= 0
            })?;
            decode_hotkey(first).map(|hotkey| Action::Hotkey { keys: hotkey.to_string() })
        }
        "com.elgato.streamdeck.system.open" => {
            let path = sd.settings.get("path").and_then(|v| v.as_str())?.trim();
            let clean = path.trim_matches('"');
            (!clean.is_empty()).then(|| Action::Open { target: clean.to_owned() })
        }
        "com.elgato.streamdeck.system.website" => {
            let url = sd.settings.get("path").and_then(|v| v.as_str())?.trim();
            (!url.is_empty()).then(|| Action::Open { target: url.to_owned() })
        }
        "com.elgato.streamdeck.system.text" => {
            let mut text = sd.settings.get("pastedText").and_then(|v| v.as_str())?.to_owned();
            if sd.settings.get("isSendingEnter").and_then(|v| v.as_bool()).unwrap_or(false) && !text.ends_with('\n') {
                text.push('\n');
            }
            (!text.is_empty()).then_some(Action::Text { text })
        }
        "com.elgato.streamdeck.system.multimedia" => {
            let action = sd.settings.get("actionIdx").and_then(|v| v.as_u64())?;
            let key = match action {
                0 => MediaKey::PlayPause,
                2 => MediaKey::NextTrack,
                3 => MediaKey::PreviousTrack,
                4 => MediaKey::VolumeDown,
                5 => MediaKey::VolumeUp,
                6 => MediaKey::Mute,
                _ => return None,
            };
            Some(Action::Media { key })
        }
        _ => None,
    }
}

fn decode_hotkey(entry: &serde_json::Value) -> Option<Hotkey> {
    let vkey = entry.get("VKeyCode").and_then(|v| v.as_i64()).unwrap_or(-1);
    let native = entry.get("NativeCode").and_then(|v| v.as_i64()).unwrap_or(-1);
    let key = vk_to_key(vkey).or_else(|| macos_keycode_to_key(native))?;

    let mut modifiers = Modifiers {
        meta: entry.get("KeyCmd").and_then(|v| v.as_bool()).unwrap_or(false),
        ctrl: entry.get("KeyCtrl").and_then(|v| v.as_bool()).unwrap_or(false),
        alt: entry.get("KeyOption").and_then(|v| v.as_bool()).unwrap_or(false),
        shift: entry.get("KeyShift").and_then(|v| v.as_bool()).unwrap_or(false),
    };
    if !modifiers.meta && !modifiers.ctrl && !modifiers.alt && !modifiers.shift {
        let mask = entry.get("KeyModifiers").and_then(|v| v.as_u64()).unwrap_or(0);
        // Qt/Elgato modifier bitmask fallback: Shift=0x02000000, Control=0x04000000, Alt=0x08000000, Meta=0x10000000,
        // or low-bit form Shift=1, Ctrl=2, Alt=4, Cmd=8.
        if mask >= 0x0200_0000 {
            modifiers.shift = (mask & 0x0200_0000) != 0;
            modifiers.ctrl = (mask & 0x0400_0000) != 0;
            modifiers.alt = (mask & 0x0800_0000) != 0;
            modifiers.meta = (mask & 0x1000_0000) != 0;
        } else {
            modifiers.shift = (mask & 1) != 0;
            modifiers.ctrl = (mask & 2) != 0;
            modifiers.alt = (mask & 4) != 0;
            modifiers.meta = (mask & 8) != 0;
        }
    }
    Some(Hotkey { modifiers, key })
}

fn vk_to_key(code: i64) -> Option<Key> {
    match code {
        48..=57 => Some(Key::Char((code as u8) as char)),
        65..=90 => Some(Key::Char(((code as u8) + 32) as char)),
        112..=130 => Some(Key::F((code - 111) as u8)),
        8 => Some(Key::Backspace),
        9 => Some(Key::Tab),
        13 => Some(Key::Enter),
        27 => Some(Key::Escape),
        32 => Some(Key::Space),
        33 => Some(Key::PageUp),
        34 => Some(Key::PageDown),
        35 => Some(Key::End),
        36 => Some(Key::Home),
        37 => Some(Key::Left),
        38 => Some(Key::Up),
        39 => Some(Key::Right),
        40 => Some(Key::Down),
        46 => Some(Key::Delete),
        186 => Some(Key::Char(';')),
        187 => Some(Key::Char('=')),
        188 => Some(Key::Char(',')),
        189 => Some(Key::Char('-')),
        190 => Some(Key::Char('.')),
        191 => Some(Key::Char('/')),
        192 => Some(Key::Char('`')),
        219 => Some(Key::Char('[')),
        220 => Some(Key::Char('\\')),
        221 => Some(Key::Char(']')),
        222 => Some(Key::Char('\'')),
        _ => None,
    }
}

fn macos_keycode_to_key(code: i64) -> Option<Key> {
    match code {
        0 => Some(Key::Char('a')),
        1 => Some(Key::Char('s')),
        2 => Some(Key::Char('d')),
        3 => Some(Key::Char('f')),
        4 => Some(Key::Char('h')),
        5 => Some(Key::Char('g')),
        6 => Some(Key::Char('z')),
        7 => Some(Key::Char('x')),
        8 => Some(Key::Char('c')),
        9 => Some(Key::Char('v')),
        11 => Some(Key::Char('b')),
        12 => Some(Key::Char('q')),
        13 => Some(Key::Char('w')),
        14 => Some(Key::Char('e')),
        15 => Some(Key::Char('r')),
        16 => Some(Key::Char('y')),
        17 => Some(Key::Char('t')),
        18 => Some(Key::Char('1')),
        19 => Some(Key::Char('2')),
        20 => Some(Key::Char('3')),
        21 => Some(Key::Char('4')),
        22 => Some(Key::Char('6')),
        23 => Some(Key::Char('5')),
        24 => Some(Key::Char('=')),
        25 => Some(Key::Char('9')),
        26 => Some(Key::Char('7')),
        27 => Some(Key::Char('-')),
        28 => Some(Key::Char('8')),
        29 => Some(Key::Char('0')),
        30 => Some(Key::Char(']')),
        31 => Some(Key::Char('o')),
        32 => Some(Key::Char('u')),
        33 => Some(Key::Char('[')),
        34 => Some(Key::Char('i')),
        35 => Some(Key::Char('p')),
        36 => Some(Key::Enter),
        37 => Some(Key::Char('l')),
        38 => Some(Key::Char('j')),
        39 => Some(Key::Char('\'')),
        40 => Some(Key::Char('k')),
        41 => Some(Key::Char(';')),
        42 => Some(Key::Char('\\')),
        43 => Some(Key::Char(',')),
        44 => Some(Key::Char('/')),
        45 => Some(Key::Char('n')),
        46 => Some(Key::Char('m')),
        47 => Some(Key::Char('.')),
        48 => Some(Key::Tab),
        49 => Some(Key::Space),
        50 => Some(Key::Char('`')),
        51 => Some(Key::Backspace),
        53 => Some(Key::Escape),
        115 => Some(Key::Home),
        116 => Some(Key::PageUp),
        117 => Some(Key::Delete),
        119 => Some(Key::End),
        121 => Some(Key::PageDown),
        122 => Some(Key::F(1)),
        120 => Some(Key::F(2)),
        99 => Some(Key::F(3)),
        118 => Some(Key::F(4)),
        96 => Some(Key::F(5)),
        97 => Some(Key::F(6)),
        98 => Some(Key::F(7)),
        100 => Some(Key::F(8)),
        101 => Some(Key::F(9)),
        109 => Some(Key::F(10)),
        103 => Some(Key::F(11)),
        111 => Some(Key::F(12)),
        123 => Some(Key::Left),
        124 => Some(Key::Right),
        125 => Some(Key::Down),
        126 => Some(Key::Up),
        _ => None,
    }
}

/// Ensures `PathBuf` isn't unused even if callers only use normalized strings.
#[allow(dead_code)]
fn _keep_path(_: PathBuf) {}

#[cfg(test)]
mod tests {
    use std::io::Write;
    use zip::{ZipWriter, write::SimpleFileOptions};

    use super::*;

    fn make_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut cursor = Cursor::new(Vec::new());
        {
            let mut zip = ZipWriter::new(&mut cursor);
            let options = SimpleFileOptions::default();
            for (name, data) in entries {
                zip.start_file(*name, options).unwrap();
                zip.write_all(data).unwrap();
            }
            zip.finish().unwrap();
        }
        cursor.into_inner()
    }

    #[test]
    fn parses_actions_folders_and_skips_plugins_and_dials() {
        let root = r#"{
            "Name": "Studio",
            "Device": { "Model": "20GAA9901" },
            "Pages": { "Current": "page-1", "Pages": ["page-1"] }
        }"#;
        let page = r#"{
            "Controllers": [
                {
                    "Type": "Keypad",
                    "Actions": {
                        "0,0": {
                            "UUID": "com.elgato.streamdeck.system.hotkey",
                            "Settings": { "Hotkeys": [{ "VKeyCode": 67, "KeyCmd": true, "KeyShift": true }] },
                            "States": [{ "Title": "Copy" }]
                        },
                        "1,0": {
                            "UUID": "com.elgato.streamdeck.system.website",
                            "Settings": { "path": "https://openstreamdeck.com" },
                            "States": [{ "Title": "Site" }]
                        },
                        "2,0": {
                            "UUID": "com.elgato.streamdeck.system.text",
                            "Settings": { "pastedText": "echo hi", "isSendingEnter": true },
                            "States": [{ "Title": "Greet" }]
                        },
                        "3,0": {
                            "UUID": "com.elgato.streamdeck.profile.openchild",
                            "Settings": { "ProfileUUID": "folder-1" },
                            "States": [{ "Title": "More" }]
                        },
                        "4,0": {
                            "UUID": "com.example.proprietary.plugin",
                            "States": [{ "Title": "Plugin" }]
                        }
                    }
                },
                {
                    "Type": "Encoder",
                    "Actions": { "0,0": { "UUID": "com.elgato.dial" } }
                }
            ]
        }"#;
        let folder = r#"{
            "Controllers": [{
                "Type": "Keypad",
                "Actions": {
                    "0,0": { "UUID": "com.elgato.streamdeck.profile.backtoparent", "States": [{ "Title": "Back" }] },
                    "1,0": {
                        "UUID": "com.elgato.streamdeck.system.multimedia",
                        "Settings": { "actionIdx": 6 },
                        "States": [{ "Title": "Mute" }]
                    }
                }
            }]
        }"#;

        let bytes = make_zip(&[
            ("Test.sdProfile/manifest.json", root.as_bytes()),
            ("Test.sdProfile/Profiles/page-1/manifest.json", page.as_bytes()),
            ("Test.sdProfile/Profiles/folder-1/manifest.json", folder.as_bytes()),
        ]);

        let parsed = parse(&bytes).unwrap();
        assert_eq!(parsed.profile.name, "Studio");
        assert_eq!(parsed.grid, Grid { columns: 5, rows: 3 });
        assert_eq!(parsed.imported_keys, 6);
        assert_eq!(parsed.skipped_actions, 1);
        assert_eq!(parsed.skipped_dials, 1);
        let buttons = &parsed.profile.pages[0].buttons;
        assert_eq!(buttons[0].action, Some(Action::Hotkey { keys: format!("{}+shift+c", crate::core::keys::META) }));
        assert_eq!(buttons[1].action, Some(Action::Open { target: "https://openstreamdeck.com".into() }));
        assert_eq!(buttons[2].action, Some(Action::Text { text: "echo hi\n".into() }));
        let inner = &buttons[3].folder.as_ref().unwrap().pages[0].buttons;
        assert_eq!(inner.len(), 1);
        assert_eq!(inner[0].slot, 1);
        assert_eq!(inner[0].action, Some(Action::Media { key: MediaKey::Mute }));
    }
}
