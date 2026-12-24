use std::{path::PathBuf, sync::Arc};

use anyhow::Context;
use openstreamdeck::{
    core::app::{Core, Paths},
    host::i18n::Lang,
    net::{editor::HostHooks, server},
    os::Os,
};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt::init();
    let root =
        std::env::args_os().nth(1).map(PathBuf::from).context("usage: cargo run --example dev -- <data folder>")?;
    let core = Core::open(Paths { root }, Lang::system(), os())?;
    let services = server::start(core.clone(), HostHooks::default()).await?;
    println!("editor {}", services.editor.url(None));
    match services.phone.borrow().as_ref() {
        Ok(port) => println!("pair {}", core.start_pairing(*port).url),
        Err(error) => eprintln!("phone server unavailable, trying again: {error}"),
    }
    tokio::signal::ctrl_c().await?;
    services.stop();
    Ok(())
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn os() -> Arc<dyn Os> {
    Arc::new(openstreamdeck::os::Native)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn os() -> Arc<dyn Os> {
    Arc::new(openstreamdeck::os::Headless)
}
