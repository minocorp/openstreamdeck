//! `windows-update.json`, as `scripts/win-update-manifest.mjs` writes it.

use anyhow::{Context, bail};
use aws_lc_rs::signature::{ED25519, UnparsedPublicKey};
use base64::Engine;
use serde::Deserialize;
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Deserialize)]
pub struct Manifest {
    pub version: String,
    pub x64: Option<Artifact>,
    pub arm64: Option<Artifact>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Artifact {
    pub url: String,
    /// Signs the version, architecture and hash together, so that an old installer cannot be offered as a new one.
    pub release_signature: String,
}

/// Whether `installer` is the one released as `version` for `arch`.
pub fn verify(
    installer: &[u8],
    artifact: &Artifact,
    version: &str,
    arch: &str,
    public_key_b64: &str,
) -> anyhow::Result<()> {
    let base64 = base64::engine::general_purpose::STANDARD;
    let public_key = base64.decode(public_key_b64.trim()).context("invalid embedded Ed25519 public key")?;
    let signature = base64.decode(artifact.release_signature.trim()).context("invalid base64 update signature")?;
    let release = format!("OpenStreamDeck {version} {arch} {}", hex::encode(Sha256::digest(installer)));
    if UnparsedPublicKey::new(&ED25519, &public_key).verify(release.as_bytes(), &signature).is_err() {
        bail!("installer Ed25519 signature verification failed");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const INSTALLER: &[u8] = b"installer binary bytes";

    #[test]
    fn accepts_only_the_installer_signed_as_that_version() {
        // Written by scripts/win-update-manifest.mjs for INSTALLER with a throwaway key.
        let public_key = "WgGfwmScpmIgdhP1QA6ixVpEhmDiOiVT2zpO677DRl0=";
        let manifest: Manifest = serde_json::from_str(
            r#"{
  "version": "0.5.0",
  "x64": {
    "url": "https://example.com/v0.5.0/OpenStreamDeck-0.5.0-x64-setup.exe",
    "sha256": "ec281620d935471cb787151ac8b4c914f06d22f670167985fd5a0c257ed51a61",
    "signature": "3YzTg+rpxmAhUyUuZqw3PfQg6TMI6P/UT37GpjfjmitvV6TEBryn3yzb0R5GDCsKFwzV8kNhf6LorucgGP1BBg==",
    "release_signature": "vTA4qukt2OGeddwV2yzJfRVsfUMk4Hsi6TrW5LuKE6BSzcztRtKS9IBOKkMuUSpwUJsPkRdOnHAMXqBfsbltDQ=="
  }
}"#,
        )
        .unwrap();
        let artifact = manifest.x64.unwrap();
        verify(INSTALLER, &artifact, &manifest.version, "x64", public_key).unwrap();
        assert!(verify(INSTALLER, &artifact, "9.9.9", "x64", public_key).is_err());
        assert!(verify(INSTALLER, &artifact, &manifest.version, "arm64", public_key).is_err());
        assert!(verify(b"tampered", &artifact, &manifest.version, "x64", public_key).is_err());
    }
}
