use std::{
    fs, io,
    path::{Path, PathBuf},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::core::fs::write_atomically;

pub const PAIRING_LIFETIME: Duration = Duration::from_secs(5 * 60);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Device {
    pub id: String,
    pub name: String,
    token_hash: String,
    pub paired_at: u64,
    #[serde(default)]
    pub last_connected_at: Option<u64>,
}

pub struct Devices {
    path: PathBuf,
    list: Vec<Device>,
}

impl Devices {
    pub fn load(path: &Path) -> anyhow::Result<Devices> {
        let list = match fs::read(path) {
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
            Err(error) => return Err(error.into()),
        };
        Ok(Devices { path: path.to_owned(), list })
    }

    pub fn load_or_recover(path: &Path) -> anyhow::Result<Devices> {
        match Devices::load(path) {
            Ok(devices) => Ok(devices),
            Err(error) => {
                tracing::warn!("devices.json is unreadable, keeping it as devices.invalid.json: {error:#}");
                let _ = fs::rename(path, path.with_file_name("devices.invalid.json"));
                Ok(Devices { path: path.to_owned(), list: Vec::new() })
            }
        }
    }

    pub fn list(&self) -> &[Device] {
        &self.list
    }

    pub fn pair(&mut self, name: &str) -> io::Result<(Device, String)> {
        let token = random_hex::<32>();
        let device = Device {
            id: random_hex::<8>(),
            name: name.to_owned(),
            token_hash: hash(&token),
            paired_at: now(),
            last_connected_at: Some(now()),
        };
        self.list.push(device.clone());
        if let Err(error) = self.save() {
            self.list.pop();
            return Err(error);
        }
        Ok((device, token))
    }

    pub fn authenticate(&mut self, token: &str, name: &str) -> io::Result<Option<Device>> {
        let token_hash = hash(token);
        let Some(device) = self.list.iter_mut().find(|device| device.token_hash == token_hash) else {
            return Ok(None);
        };
        device.last_connected_at = Some(now());
        if !name.is_empty() {
            device.name = name.to_owned();
        }
        let device = device.clone();
        self.save()?;
        Ok(Some(device))
    }

    pub fn remove(&mut self, id: &str) -> io::Result<bool> {
        let before = self.list.len();
        self.list.retain(|device| device.id != id);
        let removed = self.list.len() != before;
        if removed {
            self.save()?;
        }
        Ok(removed)
    }

    fn save(&self) -> io::Result<()> {
        write_atomically(&self.path, &serde_json::to_vec_pretty(&self.list)?)
    }
}

#[derive(Default)]
pub struct Pairing {
    active: Option<(String, Instant)>,
}

impl Pairing {
    pub fn start(&mut self) -> (String, SystemTime) {
        let code = random_hex::<16>();
        self.active = Some((hash(&code), Instant::now() + PAIRING_LIFETIME));
        (code, SystemTime::now() + PAIRING_LIFETIME)
    }

    pub fn matches(&mut self, code: &str) -> bool {
        match &self.active {
            Some((code_hash, expires)) if Instant::now() < *expires && *code_hash == hash(code) => true,
            Some((_, expires)) if Instant::now() >= *expires => {
                self.active = None;
                false
            }
            _ => false,
        }
    }

    pub fn redeem(&mut self, code: &str) -> bool {
        if self.matches(code) {
            self.active = None;
            true
        } else {
            false
        }
    }

    pub fn cancel(&mut self) {
        self.active = None;
    }
}

fn random_hex<const N: usize>() -> String {
    hex::encode(rand::random::<[u8; N]>())
}

fn hash(secret: &str) -> String {
    hex::encode(Sha256::digest(secret.as_bytes()))
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_secs())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pairs_authenticates_and_removes() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("devices.json");
        let mut devices = Devices::load(&path).unwrap();
        let (device, token) = devices.pair("iPhone").unwrap();
        assert_eq!(token.len(), 64);

        let mut reloaded = Devices::load(&path).unwrap();
        assert_eq!(reloaded.authenticate(&token, "Renamed").unwrap().unwrap().id, device.id);
        assert_eq!(reloaded.list()[0].name, "Renamed");
        assert!(reloaded.authenticate("wrong", "x").unwrap().is_none());
        assert!(!fs::read_to_string(&path).unwrap().contains(&token));

        assert!(reloaded.remove(&device.id).unwrap());
        assert!(reloaded.authenticate(&token, "x").unwrap().is_none());
        assert!(!reloaded.remove(&device.id).unwrap());
    }

    #[test]
    fn recovers_corrupt_devices_file() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("devices.json");
        fs::write(&path, "not valid json").unwrap();
        let devices = Devices::load_or_recover(&path).unwrap();
        assert!(devices.list().is_empty());
        assert!(directory.path().join("devices.invalid.json").exists());
    }

    #[test]
    fn pairing_codes_work_once() {
        let mut pairing = Pairing::default();
        let (code, _) = pairing.start();
        assert_eq!(code.len(), 32);
        assert!(!pairing.redeem("wrong"));
        assert!(pairing.matches(&code));
        assert!(pairing.redeem(&code));
        assert!(!pairing.redeem(&code));
    }

    #[test]
    fn new_codes_replace_old_ones() {
        let mut pairing = Pairing::default();
        let (old, _) = pairing.start();
        let (new, _) = pairing.start();
        assert!(!pairing.redeem(&old));
        assert!(pairing.redeem(&new));
    }

    #[test]
    fn expired_codes_are_refused() {
        let mut pairing = Pairing::default();
        let (code, _) = pairing.start();
        pairing.active.as_mut().unwrap().1 = Instant::now();
        assert!(!pairing.redeem(&code));
    }
}
