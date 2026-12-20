use std::{collections::HashSet, net::TcpListener, sync::Arc, time::Duration};

use axum::{
    Router,
    extract::{
        State, WebSocketUpgrade,
        ws::{Message, WebSocket},
    },
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use axum_server::tls_rustls::RustlsConfig;
use futures_util::{SinkExt, StreamExt};
use prost::Message as _;
use tokio::{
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

pub async fn serve(core: Arc<Core>, listener: TcpListener) -> std::io::Result<()> {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let tls =
        RustlsConfig::from_der(vec![core.identity.certificate.clone()], core.identity.private_key.clone()).await?;
    listener.set_nonblocking(true)?;
    let app = Router::new().route("/", get(upgrade)).with_state(core);
    axum_server::from_tcp_rustls(listener, tls)?.serve(app.into_make_service()).await
}

async fn upgrade(State(core): State<Arc<Core>>, upgrade: WebSocketUpgrade) -> Response {
    let upgrade = upgrade.protocols([SUBPROTOCOL]);
    if upgrade.selected_protocol().is_none() {
        return StatusCode::BAD_REQUEST.into_response();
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
