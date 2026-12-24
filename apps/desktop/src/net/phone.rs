use std::{
    collections::HashSet,
    future::{Ready, ready},
    io,
    net::TcpListener,
    sync::Arc,
    time::Duration,
};

use axum::{
    Router,
    extract::{
        State, WebSocketUpgrade,
        ws::{Message, WebSocket},
    },
    response::Response,
    routing::get,
};
use axum_server::{
    Handle,
    accept::Accept,
    tls_rustls::{RustlsAcceptor, RustlsConfig},
};
use futures_util::{SinkExt, StreamExt};
use prost::Message as _;
#[cfg(unix)]
use socket2::SockRef;
use tokio::{
    net::TcpStream,
    sync::{Semaphore, mpsc},
    task::JoinSet,
    time::{Instant, sleep_until, timeout},
};
use tokio_util::sync::CancellationToken;

use crate::{
    core::app::{Core, Shown},
    net::proto::{self, desktop_message::Body, phone_message},
};

pub const SUBPROTOCOL: &str = "deck.v2";
/// Phones from before grids could be chosen. They see the first 5x3 cells of every page.
pub const LEGACY_SUBPROTOCOL: &str = "deck.v1";
const LEGACY_COLUMNS: u32 = 5;
const LEGACY_ROWS: u32 = 3;
const HELLO_TIMEOUT: Duration = Duration::from_secs(10);
const IDLE_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_MESSAGE: usize = 64 * 1024;
const MAX_CONCURRENT_PRESSES: usize = 16;
/// Largest TCP segment sent to phones. A phone on Tailscale gets 1280-byte packets at most, and some of
/// those paths drop even full-size ones. iOS offers a post-quantum key share, which makes the first TLS
/// reply about 1.9 KB; at full size, its first packet never arrives and the phone gives up.
#[cfg(unix)]
const MAX_SEGMENT: u32 = 1160;

pub async fn serve(core: Arc<Core>, listener: TcpListener, shutdown: CancellationToken) -> io::Result<()> {
    let tls = build_tls_config(core.identity.certificate.clone(), core.identity.private_key.clone()).await?;
    listener.set_nonblocking(true)?;
    let app = Router::new().route("/", get(upgrade)).with_state(core);
    let acceptor = RustlsAcceptor::new(tls).acceptor(SmallSegments);
    let handle = Handle::new();
    let shutdown_handle = handle.clone();
    tokio::spawn(async move {
        shutdown.cancelled().await;
        shutdown_handle.graceful_shutdown(Some(Duration::from_secs(2)));
    });
    axum_server::from_tcp(listener)?.handle(handle).acceptor(acceptor).serve(app.into_make_service()).await
}

#[cfg(not(target_os = "windows"))]
async fn build_tls_config(certificate: Vec<u8>, private_key: Vec<u8>) -> io::Result<RustlsConfig> {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    RustlsConfig::from_der(vec![certificate], private_key).await
}

#[cfg(target_os = "windows")]
async fn build_tls_config(certificate: Vec<u8>, private_key: Vec<u8>) -> io::Result<RustlsConfig> {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let mut provider = rustls::crypto::aws_lc_rs::default_provider();
    // Without TCP_MAXSEG on Windows, drop post-quantum hybrid X25519MLKEM768 so the initial TLS
    // ServerHello flight stays below Tailscale's 1280-byte MTU.
    provider.kx_groups.retain(|group| group.name() != rustls::NamedGroup::X25519MLKEM768);
    let certs = vec![rustls::pki_types::CertificateDer::from(certificate)];
    let key = rustls::pki_types::PrivateKeyDer::try_from(private_key)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    let config = rustls::ServerConfig::builder_with_provider(Arc::new(provider))
        .with_safe_default_protocol_versions()
        .map_err(io::Error::other)?
        .with_no_client_auth()
        .with_single_cert(certs, key)
        .map_err(io::Error::other)?;
    Ok(RustlsConfig::from_config(Arc::new(config)))
}

#[derive(Clone, Copy)]
struct SmallSegments;

impl<S> Accept<TcpStream, S> for SmallSegments {
    type Stream = TcpStream;
    type Service = S;
    type Future = Ready<io::Result<(TcpStream, S)>>;

    fn accept(&self, stream: TcpStream, service: S) -> Self::Future {
        // The system refuses a size above the one it already chose, so a smaller path keeps its own.
        #[cfg(unix)]
        if let Err(error) = SockRef::from(&stream).set_tcp_mss(MAX_SEGMENT) {
            tracing::debug!("kept the default segment size: {error}");
        }
        ready(Ok((stream, service)))
    }
}

async fn upgrade(State(core): State<Arc<Core>>, upgrade: WebSocketUpgrade) -> Response {
    let upgrade = upgrade.protocols([SUBPROTOCOL, LEGACY_SUBPROTOCOL]);
    // A phone of another version gets a WebSocket that picks no protocol, which is how it learns to ask for an
    // update; a refused upgrade would look to it like a network failure.
    let Some(selected) = upgrade.selected_protocol() else {
        return upgrade.on_upgrade(|_| async {});
    };
    let legacy = selected == LEGACY_SUBPROTOCOL;
    upgrade.max_message_size(MAX_MESSAGE).on_upgrade(move |socket| connection(core, socket, legacy))
}

async fn connection(core: Arc<Core>, mut socket: WebSocket, legacy: bool) {
    let Ok(Some(hello)) = timeout(HELLO_TIMEOUT, receive_hello(&mut socket)).await else {
        return;
    };
    let admitted = {
        let core = core.clone();
        tokio::task::spawn_blocking(move || core.admit(&hello))
            .await
            .unwrap_or(Err(proto::rejected::Reason::Unspecified))
    };
    match admitted {
        Ok((device, issued_token)) => {
            let welcome =
                proto::Welcome { desktop_name: core.desktop_name.clone(), issued_token, ..Default::default() };
            if socket.send(encode(Body::Welcome(welcome))).await.is_ok() {
                session(core, socket, device.id, legacy).await;
            }
        }
        Err(reason) => {
            let _ = socket.send(encode(Body::Rejected(proto::Rejected { reason: reason.into() }))).await;
            let _ = socket.send(Message::Close(None)).await;
        }
    }
}

async fn receive_hello(socket: &mut WebSocket) -> Option<proto::Hello> {
    while let Some(Ok(message)) = socket.recv().await {
        match message {
            Message::Binary(bytes) => {
                return match proto::PhoneMessage::decode(bytes).ok()?.body? {
                    phone_message::Body::Hello(hello) => Some(hello),
                    phone_message::Body::Press(_) => None,
                };
            }
            Message::Close(_) => return None,
            _ => {}
        }
    }
    None
}

async fn session(core: Arc<Core>, socket: WebSocket, device_id: String, legacy: bool) {
    let guard = core.open_session(device_id);
    let closed = guard.session.closed.clone();
    let (mut sink, mut stream) = socket.split();
    let (results, mut finished) = mpsc::channel(MAX_CONCURRENT_PRESSES * 2);
    let semaphore = Arc::new(Semaphore::new(MAX_CONCURRENT_PRESSES));
    let mut in_flight = JoinSet::new();
    let mut shown = core.shown();
    shown.mark_changed();
    let mut sent = HashSet::new();
    let mut deadline = Instant::now() + IDLE_TIMEOUT;
    loop {
        let body = tokio::select! {
            () = closed.cancelled() => break,
            () = sleep_until(deadline) => break,
            Some(_) = in_flight.join_next(), if !in_flight.is_empty() => continue,
            changed = shown.changed() => {
                if changed.is_err() {
                    break;
                }
                let current = shown.borrow_and_update().clone();
                Body::ShowProfile(show_profile(&current, &mut sent, legacy))
            }
            Some(result) = finished.recv() => Body::PressResult(result),
            incoming = stream.next() => {
                deadline = Instant::now() + IDLE_TIMEOUT;
                match incoming {
                    Some(Ok(Message::Binary(bytes))) => {
                        if let Ok(proto::PhoneMessage { body: Some(phone_message::Body::Press(press)) }) = proto::PhoneMessage::decode(bytes) {
                            let core = core.clone();
                            let results = results.clone();
                            let semaphore = semaphore.clone();
                            in_flight.spawn(async move {
                                let Ok(_permit) = semaphore.acquire_owned().await else {
                                    return;
                                };
                                let outcome = core.press(&press.button_id).await;
                                let _ = results.send(proto::PressResult {
                                    press_id: press.press_id,
                                    ok: outcome.is_ok(),
                                    error_message: outcome.err().unwrap_or_default(),
                                }).await;
                            });
                        }
                        continue;
                    }
                    Some(Ok(Message::Close(_)) | Err(_)) | None => break,
                    Some(Ok(_)) => continue,
                }
            }
        };
        if sink.send(encode(body)).await.is_err() {
            break;
        }
    }
    in_flight.abort_all();
    let _ = sink.send(Message::Close(None)).await;
}

fn show_profile(shown: &Shown, sent: &mut HashSet<String>, legacy: bool) -> proto::ShowProfile {
    let profile = if legacy { legacy_profile(&shown.profile, shown.grid.columns) } else { shown.profile.clone() };
    let referenced = legacy.then(|| referenced_image_ids(&profile));
    let images = shown
        .images
        .iter()
        .filter(|(id, _)| referenced.as_ref().is_none_or(|ids| ids.contains(id.as_str())))
        .filter(|(id, _)| sent.insert((*id).clone()))
        .map(|(id, image)| (id.clone(), image.clone()))
        .collect();
    proto::ShowProfile { profile: Some(profile), images, grid: Some(shown.grid) }
}

fn referenced_image_ids(profile: &proto::Profile) -> HashSet<&str> {
    fn walk<'a>(pages: &'a [proto::Page], ids: &mut HashSet<&'a str>) {
        for button in pages.iter().flat_map(|page| &page.buttons) {
            if !button.image_id.is_empty() {
                ids.insert(button.image_id.as_str());
            }
            if let Some(folder) = &button.folder {
                walk(&folder.pages, ids);
            }
        }
    }
    let mut ids = HashSet::new();
    walk(&profile.pages, &mut ids);
    ids
}

/// The keys a deck.v1 phone can place: those in the first 5x3 cells, numbered on its 5x3 grid.
fn legacy_profile(profile: &proto::Profile, columns: u32) -> proto::Profile {
    fn fit(pages: &[proto::Page], columns: u32) -> Vec<proto::Page> {
        pages
            .iter()
            .map(|page| proto::Page {
                buttons: page
                    .buttons
                    .iter()
                    .filter_map(|button| {
                        let (row, column) = (button.slot / columns, button.slot % columns);
                        (row < LEGACY_ROWS && column < LEGACY_COLUMNS).then(|| proto::Button {
                            slot: row * LEGACY_COLUMNS + column,
                            folder: button
                                .folder
                                .as_ref()
                                .map(|folder| proto::Folder { pages: fit(&folder.pages, columns) }),
                            ..button.clone()
                        })
                    })
                    .collect(),
            })
            .collect()
    }
    proto::Profile { pages: fit(&profile.pages, columns.max(1)), ..profile.clone() }
}

fn encode(body: Body) -> Message {
    Message::Binary(proto::DesktopMessage { body: Some(body) }.encode_to_vec().into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[cfg(unix)]
    #[tokio::test]
    async fn accepted_connections_send_small_segments() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let (accepted, _client) = tokio::join!(listener.accept(), TcpStream::connect(address));
        let (stream, ()) = SmallSegments.accept(accepted.unwrap().0, ()).await.unwrap();
        assert!(SockRef::from(&stream).tcp_mss().unwrap() <= MAX_SEGMENT);
    }

    #[test]
    fn legacy_phones_get_only_visible_cells_and_images() {
        let key = |id: &str, slot: u32, image_id: &str| proto::Button {
            id: id.into(),
            slot,
            image_id: image_id.into(),
            ..Default::default()
        };
        let folder = proto::Button {
            folder: Some(proto::Folder {
                pages: vec![proto::Page { buttons: vec![key("inner", 9, "img_inner"), key("far", 7, "img_far")] }],
            }),
            ..key("folder", 10, "img_folder")
        };
        // An 8x4 grid: slot 9 is row 1 column 1, slot 7 is past column 5, slot 24 is the fourth row.
        let profile = proto::Profile {
            pages: vec![proto::Page {
                buttons: vec![
                    key("a", 0, "img_a"),
                    key("b", 4, "img_b"),
                    key("c", 5, "img_c"),
                    key("d", 9, "img_d"),
                    folder,
                    key("e", 24, "img_e"),
                ],
            }],
            ..Default::default()
        };
        let mut images = HashMap::new();
        for id in ["img_a", "img_b", "img_c", "img_d", "img_e", "img_folder", "img_inner", "img_far"] {
            images.insert(id.to_owned(), bytes::Bytes::from_static(b"png"));
        }
        let shown = Shown { profile, grid: proto::GridSize { columns: 8, rows: 4 }, images };
        let mut sent = HashSet::new();
        let legacy = show_profile(&shown, &mut sent, true);
        let buttons = &legacy.profile.as_ref().unwrap().pages[0].buttons;
        let placed: Vec<(&str, u32)> = buttons.iter().map(|button| (button.id.as_str(), button.slot)).collect();
        assert_eq!(placed, [("a", 0), ("b", 4), ("d", 6), ("folder", 7)]);
        let inner: Vec<&str> =
            buttons[3].folder.as_ref().unwrap().pages[0].buttons.iter().map(|b| b.id.as_str()).collect();
        assert_eq!(inner, ["inner"]);
        assert_eq!(buttons[3].folder.as_ref().unwrap().pages[0].buttons[0].slot, 6);
        assert!(legacy.images.contains_key("img_a"));
        assert!(legacy.images.contains_key("img_inner"));
        assert!(!legacy.images.contains_key("img_c"));
        assert!(!legacy.images.contains_key("img_e"));
        assert!(!legacy.images.contains_key("img_far"));
    }
}
