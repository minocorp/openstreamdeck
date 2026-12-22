use std::{env, path::PathBuf, process::Command};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let proto = "../../protocol/deck/v1/deck.proto";
    println!("cargo:rerun-if-changed={proto}");
    let mut config = prost_build::Config::new();
    config.protoc_executable(protoc_bin_vendored::protoc_bin_path()?);
    config.bytes(["."]);
    config.compile_protos(&[proto], &["../../protocol"])?;

    export_updater_public_key()?;

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        compile_windows_resources()?;
    }
    Ok(())
}

fn export_updater_public_key() -> Result<(), Box<dyn std::error::Error>> {
    let plist_path = "macos/Info.plist";
    println!("cargo:rerun-if-changed={plist_path}");
    let plist = std::fs::read_to_string(plist_path)?;
    let after_key =
        plist.split_once("<key>SUPublicEDKey</key>").ok_or("SUPublicEDKey missing from macos/Info.plist")?.1;
    let after_open = after_key.split_once("<string>").ok_or("SUPublicEDKey string tag missing in macos/Info.plist")?.1;
    let key =
        after_open.split_once("</string>").ok_or("SUPublicEDKey closing tag missing in macos/Info.plist")?.0.trim();
    if key.is_empty() {
        return Err("SUPublicEDKey is empty in macos/Info.plist".into());
    }
    println!("cargo:rustc-env=OSD_PUBLIC_ED25519_KEY={key}");
    Ok(())
}

fn compile_windows_resources() -> Result<(), Box<dyn std::error::Error>> {
    println!("cargo:rerun-if-changed=windows/OpenStreamDeck.rc");
    println!("cargo:rerun-if-changed=windows/OpenStreamDeck.ico");
    println!("cargo:rerun-if-changed=windows/OpenStreamDeck.exe.manifest");

    let rc = find_rc_exe().ok_or("could not find rc.exe in PATH or Windows Kits SDK")?;
    let out_dir = PathBuf::from(env::var("OUT_DIR")?);
    let res = out_dir.join("openstreamdeck.res");
    let major = env::var("CARGO_PKG_VERSION_MAJOR")?;
    let minor = env::var("CARGO_PKG_VERSION_MINOR")?;
    let patch = env::var("CARGO_PKG_VERSION_PATCH")?;
    let version = env::var("CARGO_PKG_VERSION")?;

    let manifest_template = std::fs::read_to_string("windows/OpenStreamDeck.exe.manifest")?;
    let rendered_manifest =
        manifest_template.replacen("version=\"1.0.0.0\"", &format!("version=\"{major}.{minor}.{patch}.0\""), 1);
    std::fs::write(out_dir.join("OpenStreamDeck.generated.manifest"), rendered_manifest)?;

    let status = Command::new(rc)
        .arg("/nologo")
        .arg("/I")
        .arg(&out_dir)
        .args([
            &format!("/DAPP_VERSION_MAJOR={major}"),
            &format!("/DAPP_VERSION_MINOR={minor}"),
            &format!("/DAPP_VERSION_PATCH={patch}"),
            &format!("/DAPP_VERSION_STR=\"{version}\""),
            "/fo",
        ])
        .arg(&res)
        .arg("windows/OpenStreamDeck.rc")
        .status()?;
    if !status.success() {
        return Err(format!("rc.exe exited with {status}").into());
    }
    println!("cargo:rustc-link-arg-bin=openstreamdeck={}", res.display());
    Ok(())
}

fn find_rc_exe() -> Option<PathBuf> {
    if let Some(paths) = env::var_os("PATH")
        && let Some(found) = env::split_paths(&paths).map(|dir| dir.join("rc.exe")).find(|path| path.is_file())
    {
        return Some(found);
    }
    let host = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
    for root in ["ProgramFiles(x86)", "ProgramFiles"] {
        let Some(base) = env::var_os(root) else {
            continue;
        };
        let bin = PathBuf::from(base).join("Windows Kits").join("10").join("bin");
        let Ok(entries) = std::fs::read_dir(&bin) else {
            continue;
        };
        let mut versions: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
        versions.sort_by_key(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .map(|name| name.split('.').map(|part| part.parse::<u32>().unwrap_or(0)).collect::<Vec<_>>())
                .unwrap_or_default()
        });
        for dir in versions.into_iter().rev() {
            let candidate = dir.join(host).join("rc.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}
