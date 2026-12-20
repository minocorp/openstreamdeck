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
    accept::Accept,
    tls_rustls::{RustlsAcceptor, RustlsConfig},
};
use futures_util::{SinkExt, StreamExt};
use prost::Message as _;
use socket2::SockRef;
use tokio::{
    net::TcpStream,
    sync::mpsc,
    time::{Instant, sleep_until, timeout},
};

use crate::{
    app::{Core, Shown},
    proto::{self, desktop_message::Body, phone_message},
};

pub const SUBPROTOCOL: &str = "deck.v1";
const HELLO_TIMEOUT: Duration = Duration::from_secs(10);
const IDLE_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_MESSAGE: usize = 64 * 1024;
/// Largest TCP segment sent to phones. A phone on Tailscale gets 1280-byte packets at most, and some of
/// those paths drop even full-size ones. iOS offers a post-quantum key share, which makes the first TLS
/// reply about 1.9 KB; at full size, its first packet never arrives and the phone gives up.
const MAX_SEGMENT: u32 = 1160;

pub async fn serve(core: Arc<Core>, listener: TcpListener) -> std::io::Result<()> {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let tls =
        RustlsConfig::from_der(vec![core.identity.certificate.clone()], core.identity.private_key.clone()).await?;
    listener.set_nonblocking(true)?;
    let app = Router::new().route("/", get(upgrade)).with_state(core);
    let acceptor = RustlsAcceptor::new(tls).acceptor(SmallSegments);
    axum_server::from_tcp(listener)?.acceptor(acceptor).serve(app.into_make_service()).await
}

#[derive(Clone, Copy)]
struct SmallSegments;

impl<S> Accept<TcpStream, S> for SmallSegments {
    type Stream = TcpStream;
    type Service = S;
    type Future = Ready<io::Result<(TcpStream, S)>>;

    fn accept(&self, stream: TcpStream, service: S) -> Self::Future {
        // The system refuses a size above the one it already chose, so a smaller path keeps its own.
        if let Err(error) = SockRef::from(&stream).set_tcp_mss(MAX_SEGMENT) {
            tracing::debug!("kept the default segment size: {error}");
        }
        ready(Ok((stream, service)))
    }
}

async fn upgrade(State(core): State<Arc<Core>>, upgrade: WebSocketUpgrade) -> Response {
    let upgrade = upgrade.protocols([SUBPROTOCOL]);
    // A phone of another version gets a WebSocket that picks no protocol, which is how it learns to ask for an
    // update; a refused upgrade would look to it like a network failure.
    if upgrade.selected_protocol().is_none() {
        return upgrade.on_upgrade(|_| async {});
    }
    upgrade.max_message_size(MAX_MESSAGE).on_upgrade(move |socket| connection(core, socket))
}

async fn connection(core: Arc<Core>, mut socket: WebSocket) {
    let Ok(Some(hello)) = timeout(HELLO_TIMEOUT, receive_hello(&mut socket)).await else {
        return;
    };
    match core.admit(&hello) {
        Ok((device, issued_token)) => {
            let welcome = proto::Welcome { desktop_name: core.desktop_name.clone(), issued_token };
            if socket.send(encode(Body::Welcome(welcome))).await.is_ok() {
                session(core, socket, device.id).await;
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

async fn session(core: Arc<Core>, socket: WebSocket, device_id: String) {
    let guard = core.open_session(device_id);
    let closed = guard.session.closed.clone();
    let (mut sink, mut stream) = socket.split();
    let (results, mut finished) = mpsc::unbounded_channel();
    let mut shown = core.shown();
    shown.mark_changed();
    let mut sent = HashSet::new();
    let mut deadline = Instant::now() + IDLE_TIMEOUT;
    loop {
        let body = tokio::select! {
            () = closed.cancelled() => break,
            () = sleep_until(deadline) => break,
            changed = shown.changed() => {
                if changed.is_err() {
                    break;
                }
                let current = shown.borrow_and_update().clone();
                Body::ShowProfile(show_profile(&current, &mut sent))
            }
            Some(result) = finished.recv() => Body::PressResult(result),
            incoming = stream.next() => {
                deadline = Instant::now() + IDLE_TIMEOUT;
                match incoming {
                    Some(Ok(Message::Binary(bytes))) => {
                        if let Ok(proto::PhoneMessage { body: Some(phone_message::Body::Press(press)) }) = proto::PhoneMessage::decode(bytes) {
                            let core = core.clone();
                            let results = results.clone();
                            tokio::spawn(async move {
                                let outcome = core.press(&press.button_id).await;
                                let _ = results.send(proto::PressResult {
                                    press_id: press.press_id,
                                    ok: outcome.is_ok(),
                                    error_message: outcome.err().unwrap_or_default(),
                                });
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
    let _ = sink.send(Message::Close(None)).await;
}

fn show_profile(shown: &Shown, sent: &mut HashSet<String>) -> proto::ShowProfile {
    let images = shown
        .images
        .iter()
        .filter(|(id, _)| sent.insert((*id).clone()))
        .map(|(id, png)| (id.clone(), png.clone()))
        .collect();
    proto::ShowProfile { profile: Some(shown.profile.clone()), images }
}

fn encode(body: Body) -> Message {
    Message::Binary(proto::DesktopMessage { body: Some(body) }.encode_to_vec().into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn accepted_connections_send_small_segments() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let (accepted, _client) = tokio::join!(listener.accept(), TcpStream::connect(address));
        let (stream, ()) = SmallSegments.accept(accepted.unwrap().0, ()).await.unwrap();
        assert!(SockRef::from(&stream).tcp_mss().unwrap() <= MAX_SEGMENT);
    }
}
