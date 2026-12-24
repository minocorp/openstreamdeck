use std::{
    io,
    net::{Ipv4Addr, TcpListener},
    sync::{Arc, Mutex},
    time::Duration,
};

use mdns_sd::ServiceDaemon;
use tokio::{sync::watch, time::sleep};
use tokio_util::sync::CancellationToken;

use crate::{
    core::app::Core,
    net::{
        discovery,
        editor::{self, HostHooks},
        phone,
    },
};

/// How often a port another program holds is tried again.
const PORT_RETRY: Duration = Duration::from_secs(2);

/// The port phones connect to, or why it cannot be listened on yet.
pub type PhoneStatus = watch::Receiver<Result<u16, Arc<io::Error>>>;

type Advertisement = Arc<Mutex<Option<(ServiceDaemon, String)>>>;

pub struct Services {
    pub phone: PhoneStatus,
    pub requested_port: u16,
    pub editor: editor::Running,
    advertisement: Advertisement,
    shutdown: CancellationToken,
}

impl Services {
    pub fn stop(&self) {
        self.shutdown.cancel();
        let advertised = self.advertisement.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).take();
        if let Some((daemon, name)) = advertised {
            if let Ok(done) = daemon.unregister(&name) {
                let _ = done.recv_timeout(Duration::from_secs(1));
            }
            let _ = daemon.shutdown();
        }
    }
}

pub async fn start(core: Arc<Core>, hooks: HostHooks) -> io::Result<Services> {
    let shutdown = CancellationToken::new();
    let advertisement = Advertisement::default();
    let requested_port = core.config().port();
    let (status, phone) = serve_phones(core.clone(), requested_port, advertisement.clone(), shutdown.clone());
    tokio::spawn(status);
    let editor = editor::start(core, phone.clone(), hooks, shutdown.clone()).await?;
    Ok(Services { phone, requested_port, editor, advertisement, shutdown })
}

/// Serves phones on `port`, as soon as it is free. The first attempt is made before this returns.
fn serve_phones(
    core: Arc<Core>,
    port: u16,
    advertisement: Advertisement,
    shutdown: CancellationToken,
) -> (impl Future<Output = ()>, PhoneStatus) {
    let bind = move || {
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, port))?;
        let bound = listener.local_addr()?.port();
        io::Result::Ok((listener, bound))
    };
    let first = bind();
    let (status, watched) = watch::channel(match &first {
        Ok((_, bound)) => Ok(*bound),
        Err(error) => Err(Arc::new(io::Error::new(error.kind(), error.to_string()))),
    });
    let serve = async move {
        let (listener, bound) = match first {
            Ok(bound) => bound,
            Err(error) => {
                tracing::warn!("port {port} is not available, trying again: {error}");
                loop {
                    tokio::select! {
                        () = shutdown.cancelled() => return,
                        () = sleep(PORT_RETRY) => {}
                    }
                    if let Ok(bound) = bind() {
                        break bound;
                    }
                }
            }
        };
        let _ = status.send_replace(Ok(bound));
        {
            let mut slot = advertisement.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            if shutdown.is_cancelled() {
                return;
            }
            *slot = discovery::advertise(&core.identity.id, bound)
                .inspect_err(|error| tracing::warn!("Bonjour is unavailable: {error}"))
                .ok();
        }
        if let Err(error) = phone::serve(core, listener, shutdown).await {
            tracing::error!("phone server stopped: {error}");
        }
    };
    (serve, watched)
}
