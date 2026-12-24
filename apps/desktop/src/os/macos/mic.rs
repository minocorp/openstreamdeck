use std::{
    collections::HashMap,
    ffi::c_void,
    ptr::{NonNull, null},
    sync::{Mutex, PoisonError},
};

use objc2_core_audio::{
    AudioObjectGetPropertyData, AudioObjectID, AudioObjectIsPropertySettable, AudioObjectPropertyAddress,
    AudioObjectPropertyScope, AudioObjectPropertySelector, AudioObjectSetPropertyData, kAudioDevicePropertyMute,
    kAudioDevicePropertyVolumeScalar, kAudioHardwarePropertyDefaultInputDevice, kAudioObjectPropertyElementMain,
    kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyScopeInput, kAudioObjectSystemObject,
};

use crate::os::Failure;

/// Input channels looked at on a device without a volume control for all of them at once.
const CHANNELS: u32 = 32;

type Volumes = Vec<(u32, f32)>;

/// The volumes each device had before it was muted by turning them down.
static TURNED_DOWN: Mutex<Option<HashMap<AudioObjectID, Volumes>>> = Mutex::new(None);

pub fn muted() -> Option<bool> {
    read(&Device(default_input()?))
}

pub fn set_muted(muted: bool) -> Result<(), Failure> {
    let device = default_input().ok_or(Failure::Unsupported)?;
    let mut turned_down = TURNED_DOWN.lock().unwrap_or_else(PoisonError::into_inner);
    write(&Device(device), muted, turned_down.get_or_insert_default().entry(device).or_default())
}

trait Controls {
    /// The mute switch, if the device has one that can be set.
    fn switch(&self) -> Option<bool>;
    fn set_switch(&self, muted: bool) -> bool;
    /// The input volumes that can be set.
    fn volumes(&self) -> Volumes;
    fn set_volume(&self, element: u32, volume: f32) -> bool;
}

fn read(device: &impl Controls) -> Option<bool> {
    device.switch().or_else(|| {
        let volumes = device.volumes();
        (!volumes.is_empty()).then(|| volumes.iter().all(|&(_, volume)| volume == 0.0))
    })
}

fn write(device: &impl Controls, muted: bool, before: &mut Volumes) -> Result<(), Failure> {
    let done = if device.switch().is_some() {
        device.set_switch(muted)
    } else {
        let now = device.volumes();
        let silent = now.iter().all(|&(_, volume)| volume == 0.0);
        let wanted: Volumes = if muted {
            if !silent {
                before.clone_from(&now);
            }
            now.iter().map(|&(element, _)| (element, 0.0)).collect()
        } else if !silent {
            return Ok(());
        } else if before.is_empty() {
            now.iter().map(|&(element, _)| (element, 1.0)).collect()
        } else {
            before.clone()
        };
        !wanted.is_empty() && wanted.iter().all(|&(element, volume)| device.set_volume(element, volume))
    };
    if done { Ok(()) } else { Err(Failure::Unsupported) }
}

struct Device(AudioObjectID);

impl Controls for Device {
    fn switch(&self) -> Option<bool> {
        let address = input(kAudioDevicePropertyMute, kAudioObjectPropertyElementMain);
        if !settable(self.0, address) {
            return None;
        }
        get::<u32>(self.0, address).map(|muted| muted != 0)
    }

    fn set_switch(&self, muted: bool) -> bool {
        set(self.0, input(kAudioDevicePropertyMute, kAudioObjectPropertyElementMain), u32::from(muted))
    }

    fn volumes(&self) -> Volumes {
        let volume = |element| {
            let address = input(kAudioDevicePropertyVolumeScalar, element);
            settable(self.0, address).then(|| get::<f32>(self.0, address)).flatten().map(|volume| (element, volume))
        };
        match volume(kAudioObjectPropertyElementMain) {
            Some(all) => vec![all],
            None => (1..=CHANNELS).filter_map(volume).collect(),
        }
    }

    fn set_volume(&self, element: u32, volume: f32) -> bool {
        set(self.0, input(kAudioDevicePropertyVolumeScalar, element), volume)
    }
}

fn input(selector: AudioObjectPropertySelector, element: u32) -> AudioObjectPropertyAddress {
    address(selector, kAudioObjectPropertyScopeInput, element)
}

fn address(
    selector: AudioObjectPropertySelector,
    scope: AudioObjectPropertyScope,
    element: u32,
) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress { mSelector: selector, mScope: scope, mElement: element }
}

fn default_input() -> Option<AudioObjectID> {
    let address = address(
        kAudioHardwarePropertyDefaultInputDevice,
        kAudioObjectPropertyScopeGlobal,
        kAudioObjectPropertyElementMain,
    );
    get::<AudioObjectID>(kAudioObjectSystemObject as AudioObjectID, address).filter(|&device| device != 0)
}

fn get<T: Copy + Default>(object: AudioObjectID, mut address: AudioObjectPropertyAddress) -> Option<T> {
    let mut value = T::default();
    let mut size = size_of::<T>() as u32;
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            NonNull::from(&mut address),
            0,
            null(),
            NonNull::from(&mut size),
            NonNull::from(&mut value).cast::<c_void>(),
        )
    };
    (status == 0).then_some(value)
}

fn set<T>(object: AudioObjectID, mut address: AudioObjectPropertyAddress, mut value: T) -> bool {
    let status = unsafe {
        AudioObjectSetPropertyData(
            object,
            NonNull::from(&mut address),
            0,
            null(),
            size_of::<T>() as u32,
            NonNull::from(&mut value).cast::<c_void>(),
        )
    };
    status == 0
}

fn settable(object: AudioObjectID, mut address: AudioObjectPropertyAddress) -> bool {
    let mut settable = 0u8;
    let status =
        unsafe { AudioObjectIsPropertySettable(object, NonNull::from(&mut address), NonNull::from(&mut settable)) };
    status == 0 && settable != 0
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use super::*;

    struct Channels(RefCell<Volumes>);

    impl Controls for Channels {
        fn switch(&self) -> Option<bool> {
            None
        }

        fn set_switch(&self, _: bool) -> bool {
            false
        }

        fn volumes(&self) -> Volumes {
            self.0.borrow().clone()
        }

        fn set_volume(&self, element: u32, volume: f32) -> bool {
            self.0.borrow_mut().iter_mut().filter(|(e, _)| *e == element).for_each(|channel| channel.1 = volume);
            true
        }
    }

    #[test]
    fn a_device_without_a_switch_is_muted_by_volume_and_restored() {
        let device = Channels(RefCell::new(vec![(1, 0.4), (2, 0.7)]));
        let mut before = Volumes::new();
        assert_eq!(read(&device), Some(false));
        write(&device, true, &mut before).unwrap();
        write(&device, true, &mut before).unwrap();
        assert_eq!(read(&device), Some(true));
        write(&device, false, &mut before).unwrap();
        assert_eq!(device.volumes(), [(1, 0.4), (2, 0.7)]);
        write(&device, false, &mut before).unwrap();
        assert_eq!(device.volumes(), [(1, 0.4), (2, 0.7)]);
    }

    #[test]
    fn a_device_with_nothing_to_set_cannot_be_muted() {
        let device = Channels(RefCell::default());
        assert_eq!(read(&device), None);
        assert_eq!(write(&device, true, &mut Volumes::new()), Err(Failure::Unsupported));
    }
}
