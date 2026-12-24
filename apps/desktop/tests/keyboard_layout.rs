//! Text Input Sources answers only on the main thread, so this runs without the test harness.

#[cfg(target_os = "macos")]
fn main() {
    use openstreamdeck::os::macos::{Keymap, watch_keyboard_layout};

    let layout = |name: &str| Keymap::of_layout(&format!("com.apple.keylayout.{name}")).expect(name);

    let us = layout("US");
    assert_eq!(us.stroke('z', false), Some((0x06, false)));
    assert_eq!(us.stroke('.', false), Some((0x2F, false)));

    let german = layout("German");
    assert_eq!(german.stroke('z', false), Some((0x10, false)));
    assert_eq!(german.stroke('y', true), Some((0x06, false)));

    let french = layout("French");
    assert_eq!(french.stroke('a', true), Some((0x0C, false)));
    assert_eq!(french.stroke('z', true), Some((0x0D, false)));
    assert_eq!(french.stroke('.', false), Some((0x2B, true)));

    let dvorak = layout("DVORAK-QWERTYCMD");
    assert_eq!(dvorak.stroke('s', false), Some((0x29, false)));
    assert_eq!(dvorak.stroke('s', true), Some((0x01, false)));

    // Whatever is selected here, Korean included, shortcuts follow a layout that types Latin letters.
    watch_keyboard_layout();
    assert!(openstreamdeck::os::macos::current_stroke('a', false).is_some());
    println!("keyboard layouts: ok");
}

#[cfg(not(target_os = "macos"))]
fn main() {}
