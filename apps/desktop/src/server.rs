use std::{
    net::{Ipv4Addr, TcpListener},
    sync::Arc,
    time::Duration,
};

use mdns_sd::ServiceDaemon;

use crate::{
    app::Core,
    discovery,
    editor::{self, HostHooks, Picker},
    phone,
};

pub struct Services {
    pub phone: Result<u16, std::io::Error>,
    pub editor: editor::Running,
    discovery: Option<(ServiceDaemon, String)>,
}

impl Services {
    pub fn stop(&self) {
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
    let phone = TcpListener::bind((Ipv4Addr::UNSPECIFIED, core.config().port())).and_then(|listener| {
        let port = listener.local_addr()?.port();
        let server = core.clone();
        tokio::spawn(async move {
            if let Err(error) = phone::serve(server, listener).await {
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
    let editor = editor::start_with_hooks(core, *phone.as_ref().unwrap_or(&0), hooks).await?;
    Ok(Services { phone, editor, discovery })
}
