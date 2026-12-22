use std::{
    net::{Ipv4Addr, TcpListener},
    sync::Arc,
    time::Duration,
};

use mdns_sd::ServiceDaemon;
use tokio_util::sync::CancellationToken;

use crate::{
    core::app::Core,
    net::{
        discovery,
        editor::{self, HostHooks, Picker},
        phone,
    },
};

pub struct Services {
    pub phone: Result<u16, std::io::Error>,
    pub phone_port_bound: u16,
    pub editor: editor::Running,
    discovery: Option<(ServiceDaemon, String)>,
    shutdown: CancellationToken,
}

impl Services {
    pub fn stop(&self) {
        self.shutdown.cancel();
        if let Some((daemon, name)) = &self.discovery {
            if let Ok(done) = daemon.unregister(name) {
                let _ = done.recv_timeout(Duration::from_secs(1));
            }
            let _ = daemon.shutdown();
        }
    }
}

pub async fn start(core: Arc<Core>, picker: Option<Picker>) -> std::io::Result<Services> {
    start_with_hooks(core, HostHooks { picker, ..Default::default() }).await
}

pub async fn start_with_hooks(core: Arc<Core>, hooks: HostHooks) -> std::io::Result<Services> {
    let shutdown = CancellationToken::new();
    let requested_port = core.config().port();
    let phone = TcpListener::bind((Ipv4Addr::UNSPECIFIED, requested_port)).and_then(|listener| {
        let port = listener.local_addr()?.port();
        let server = core.clone();
        let token = shutdown.clone();
        tokio::spawn(async move {
            if let Err(error) = phone::serve(server, listener, token).await {
                tracing::error!("phone server stopped: {error}");
            }
        });
        Ok(port)
    });
    let discovery = match &phone {
        Ok(port) => discovery::advertise(&core.identity.id, *port)
            .inspect_err(|error| tracing::warn!("Bonjour is unavailable: {error}"))
            .ok(),
        Err(_) => None,
    };
    let bound = *phone.as_ref().unwrap_or(&0);
    let editor = editor::start_with_hooks(core, bound, hooks, shutdown.clone()).await?;
    Ok(Services { phone, phone_port_bound: requested_port, editor, discovery, shutdown })
}
