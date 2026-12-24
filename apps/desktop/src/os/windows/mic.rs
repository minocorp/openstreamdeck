use windows::Win32::{
    Media::Audio::{
        Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator, MMDeviceEnumerator, eCapture, eCommunications,
    },
    System::Com::{CLSCTX_ALL, CoCreateInstance},
};

use super::ComGuard;
use crate::os::Failure;

pub fn muted() -> Option<bool> {
    with_microphone(|volume| unsafe { volume.GetMute() }).map(|muted| muted.as_bool())
}

pub fn set_muted(muted: bool) -> Result<(), Failure> {
    with_microphone(|volume| unsafe { volume.SetMute(muted, std::ptr::null()) }).ok_or(Failure::Unsupported)
}

/// The one calls use, which Windows lets the user choose apart from the default for recording.
fn with_microphone<T>(work: impl FnOnce(&IAudioEndpointVolume) -> windows::core::Result<T>) -> Option<T> {
    let _com = ComGuard::init();
    let enumerator: IMMDeviceEnumerator = unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.ok()?;
    let device = unsafe { enumerator.GetDefaultAudioEndpoint(eCapture, eCommunications) }.ok()?;
    let volume: IAudioEndpointVolume = unsafe { device.Activate(CLSCTX_ALL, None) }.ok()?;
    work(&volume).ok()
}
