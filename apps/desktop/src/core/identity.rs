use std::{fs, io, path::Path};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::core::fs::write_atomically;

pub struct Identity {
    pub id: String,
    pub certificate: Vec<u8>,
    pub private_key: Vec<u8>,
}

#[derive(Serialize, Deserialize)]
struct Stored {
    id: String,
    certificate: String,
    private_key: String,
}

impl Identity {
    pub fn load_or_create(path: &Path) -> anyhow::Result<Identity> {
        match fs::read(path) {
            Ok(bytes) => match parse(&bytes) {
                Ok(identity) => Ok(identity),
                Err(error) => {
                    tracing::warn!("identity.json is unreadable, keeping it as identity.invalid.json: {error:#}");
                    let _ = fs::rename(path, path.with_file_name("identity.invalid.json"));
                    Self::create_and_save(path)
                }
            },
            Err(error) if error.kind() == io::ErrorKind::NotFound => Self::create_and_save(path),
            Err(error) => Err(error.into()),
        }
    }

    fn create_and_save(path: &Path) -> anyhow::Result<Identity> {
        let identity = Identity::generate()?;
        let stored = Stored {
            id: identity.id.clone(),
            certificate: hex::encode(&identity.certificate),
            private_key: hex::encode(&identity.private_key),
        };
        write_atomically(path, &serde_json::to_vec_pretty(&stored)?)?;
        Ok(identity)
    }

    fn generate() -> anyhow::Result<Identity> {
        let generated = rcgen::generate_simple_self_signed(vec!["openstreamdeck.local".to_owned()])?;
        Ok(Identity {
            id: hex::encode(rand::random::<[u8; 16]>()),
            certificate: generated.cert.der().to_vec(),
            private_key: generated.signing_key.serialize_der(),
        })
    }

    pub fn fingerprint(&self) -> String {
        hex::encode(Sha256::digest(&self.certificate))
    }
}

fn parse(bytes: &[u8]) -> anyhow::Result<Identity> {
    let stored: Stored = serde_json::from_slice(bytes)?;
    Ok(Identity {
        id: stored.id,
        certificate: hex::decode(stored.certificate)?,
        private_key: hex::decode(stored.private_key)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_once_and_reloads() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("identity.json");
        let created = Identity::load_or_create(&path).unwrap();
        let loaded = Identity::load_or_create(&path).unwrap();
        assert_eq!(created.id, loaded.id);
        assert_eq!(created.fingerprint(), loaded.fingerprint());
        assert_eq!(created.fingerprint().len(), 64);
        assert_eq!(created.id.len(), 32);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
    }

    #[test]
    fn recovers_corrupt_identity_file() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("identity.json");
        fs::write(&path, "corrupt").unwrap();
        let created = Identity::load_or_create(&path).unwrap();
        assert_eq!(created.id.len(), 32);
        assert!(directory.path().join("identity.invalid.json").exists());
    }
}
