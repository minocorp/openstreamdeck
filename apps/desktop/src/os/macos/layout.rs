//! Which key types a character on the keyboard layout in use.
//!
//! Text Input Sources may only be asked on the main thread, so the answer is kept for the threads that press keys.

use std::{
    collections::HashMap,
    ffi::c_void,
    ptr::{NonNull, null},
    sync::{PoisonError, RwLock},
};

use objc2::MainThreadMarker;
use objc2_core_foundation::{
    CFData, CFDictionary, CFNotificationCenter, CFNotificationName, CFNotificationSuspensionBehavior, CFRetained,
    CFString, CFType,
};

/// The codes of the keys that type characters, leaving out the keypad.
const TYPING_KEYS: std::ops::RangeInclusive<u16> = 0x00..=0x32;
const COMMAND: u32 = 0x01;
const SHIFT: u32 = 0x02;
const ACTION_DISPLAY: u16 = 3;
const NO_DEAD_KEYS: u32 = 1;

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    static kTISPropertyUnicodeKeyLayoutData: &'static CFString;
    static kTISPropertyInputSourceID: &'static CFString;
    static kTISNotifySelectedKeyboardInputSourceChanged: &'static CFString;
    fn TISCopyCurrentASCIICapableKeyboardLayoutInputSource() -> Option<NonNull<CFType>>;
    fn TISCreateInputSourceList(properties: Option<&CFDictionary>, include_all: u8) -> Option<NonNull<CFType>>;
    fn TISGetInputSourceProperty(source: &CFType, key: &CFString) -> *const c_void;
    fn LMGetKbdType() -> u8;
    fn UCKeyTranslate(
        layout: *const u8,
        code: u16,
        action: u16,
        modifiers: u32,
        keyboard: u32,
        options: u32,
        dead_keys: *mut u32,
        capacity: usize,
        length: *mut usize,
        characters: *mut u16,
    ) -> i32;
}

static CURRENT: RwLock<Option<Keymap>> = RwLock::new(None);

/// A key code, and whether Shift has to be held for it to type the character.
pub type Stroke = (u16, bool);

pub struct Keymap {
    plain: HashMap<char, Stroke>,
    command: HashMap<char, Stroke>,
}

impl Keymap {
    fn new(translate: impl Fn(u16, u32) -> Option<char>) -> Keymap {
        let table = |held: u32| {
            let mut keys = HashMap::new();
            for shift in [false, true] {
                for code in TYPING_KEYS {
                    if let Some(c) = translate(code, held | if shift { SHIFT } else { 0 }) {
                        keys.entry(c).or_insert((code, shift));
                    }
                }
            }
            keys
        };
        Keymap { plain: table(0), command: table(COMMAND) }
    }

    /// Shortcuts with Command may use a table of their own, as on "Dvorak - QWERTY ⌘".
    pub fn stroke(&self, c: char, command: bool) -> Option<Stroke> {
        command.then(|| self.command.get(&c)).flatten().or_else(|| self.plain.get(&c)).copied()
    }

    /// The layout with the given input source ID, enabled or not. Only the main thread gets an answer.
    pub fn of_layout(id: &str) -> Option<Keymap> {
        MainThreadMarker::new()?;
        let key: &CFString = unsafe { kTISPropertyInputSourceID };
        let wanted = CFString::from_str(id);
        let filter = CFDictionary::from_slices(&[key], &[&*wanted]);
        let list = unsafe { TISCreateInputSourceList(Some(filter.as_opaque()), 1) }?;
        let list = unsafe { CFRetained::from_raw(list.cast::<objc2_core_foundation::CFArray<CFType>>()) };
        read(&*list.get(0)?)
    }
}

fn read(source: &CFType) -> Option<Keymap> {
    let data = unsafe { TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) };
    let data = unsafe { data.cast::<CFData>().as_ref() }?;
    let keyboard = u32::from(unsafe { LMGetKbdType() });
    Some(Keymap::new(|code, modifiers| {
        let mut dead_keys = 0;
        let mut length = 0;
        let mut characters = [0u16; 4];
        let status = unsafe {
            UCKeyTranslate(
                data.byte_ptr(),
                code,
                ACTION_DISPLAY,
                modifiers,
                keyboard,
                NO_DEAD_KEYS,
                &mut dead_keys,
                characters.len(),
                &mut length,
                characters.as_mut_ptr(),
            )
        };
        if status != 0 || length != 1 {
            return None;
        }
        char::from_u32(u32::from(characters[0])).filter(|c| !c.is_control())
    }))
}

/// The current layout that can type Latin letters, which is the one shortcuts follow while typing Korean.
fn refresh() {
    let keymap = unsafe { TISCopyCurrentASCIICapableKeyboardLayoutInputSource() }
        .and_then(|source| read(&*unsafe { CFRetained::from_raw(source) }));
    *CURRENT.write().unwrap_or_else(PoisonError::into_inner) = keymap;
}

unsafe extern "C-unwind" fn on_input_source_changed(
    _center: *mut CFNotificationCenter,
    _observer: *mut c_void,
    _name: *const CFNotificationName,
    _object: *const c_void,
    _info: *const CFDictionary,
) {
    refresh();
}

/// Reads the layout now and whenever it changes. Call it once, on the main thread, before its run loop starts.
pub fn watch() {
    if MainThreadMarker::new().is_none() {
        return;
    }
    refresh();
    if let Some(center) = CFNotificationCenter::distributed_center() {
        unsafe {
            center.add_observer(
                null(),
                Some(on_input_source_changed),
                Some(kTISNotifySelectedKeyboardInputSourceChanged),
                null(),
                CFNotificationSuspensionBehavior::DeliverImmediately,
            );
        }
    }
}

/// Nothing before `watch`, or for a character the layout cannot type.
pub fn stroke(c: char, command: bool) -> Option<Stroke> {
    CURRENT.read().unwrap_or_else(PoisonError::into_inner).as_ref()?.stroke(c, command)
}
