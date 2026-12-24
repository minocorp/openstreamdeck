use std::{
    collections::{HashSet, VecDeque},
    io,
    net::TcpListener,
    sync::Arc,
    time::Duration,
};

use futures_util::{SinkExt, StreamExt};
use prost::Message as _;
#[cfg(unix)]
use socket2::SockRef;
use tokio::{
    net::TcpStream,
    sync::oneshot,
    task::JoinSet,
    time::{Instant, sleep, sleep_until, timeout},
};
use tokio_rustls::{TlsAcceptor, rustls, server::TlsStream};
use tokio_tungstenite::{
    WebSocketStream, accept_hdr_async_with_config,
    tungstenite::{
        Message,
        handshake::server::{ErrorResponse, Request, Response},
        http::{HeaderValue, header},
        protocol::WebSocketConfig,
    },
};
use tokio_util::sync::CancellationToken;

use crate::{
    core::{
        app::{Core, Shown, local_addresses},
        identity::Identity,
    },
    net::proto::{self, desktop_message::Body, phone_message},
};

pub const SUBPROTOCOL: &str = "deck.v2";
/// From the connection to the end of Hello: TLS, the upgrade request and the message.
const HELLO_TIMEOUT: Duration = Duration::from_secs(10);
/// Connections that have not said who they are. One more pushes out the oldest, so silent ones cannot keep a phone
/// out or use up the file descriptors.
const MAX_UNADMITTED: usize = 32;
const IDLE_TIMEOUT: Duration = Duration::from_secs(15);
/// Enough for every picture of a deck over a slow network.
const SEND_TIMEOUT: Duration = Duration::from_secs(60);
const SHUTDOWN_GRACE: Duration = Duration::from_secs(2);
/// Holds a Hello that lists some 1900 images.
const MAX_MESSAGE: usize = 64 * 1024;
/// Largest TCP segment sent to phones. A phone on Tailscale gets 1280-byte packets at most, and some of
/// those paths drop even full-size ones. iOS offers a post-quantum key share, which makes the first TLS
/// reply about 1.9 KB; at full size, its first packet never arrives and the phone gives up.
#[cfg(unix)]
const MAX_SEGMENT: u32 = 1160;

type Socket = WebSocketStream<TlsStream<TcpStream>>;

pub async fn serve(core: Arc<Core>, listener: TcpListener, shutdown: CancellationToken) -> io::Result<()> {
    let tls = tls_acceptor(&core.identity)?;
    listener.set_nonblocking(true)?;
    let listener = tokio::net::TcpListener::from_std(listener)?;
    let port = listener.local_addr()?.port();
    let mut connections = JoinSet::new();
    let mut unadmitted = VecDeque::<oneshot::Sender<()>>::new();
    loop {
        let accepted = tokio::select! {
            () = shutdown.cancelled() => break,
            Some(_) = connections.join_next() => continue,
            accepted = listener.accept() => accepted,
        };
        let stream = match accepted {
            Ok((stream, _)) => stream,
            Err(error) => {
                tracing::warn!("could not accept a phone: {error}");
                sleep(Duration::from_millis(100)).await;
                continue;
            }
        };
        limit_segments(&stream);
        unadmitted.retain(|waiting| !waiting.is_closed());
        if unadmitted.len() == MAX_UNADMITTED {
            unadmitted.pop_front();
        }
        let (waiting, pushed_out) = oneshot::channel();
        unadmitted.push_back(waiting);
        connections.spawn(connection(core.clone(), tls.clone(), stream, port, pushed_out, shutdown.clone()));
    }
    drop(listener);
    let _ = timeout(SHUTDOWN_GRACE, async { while connections.join_next().await.is_some() {} }).await;
    Ok(())
}

fn tls_acceptor(identity: &Identity) -> io::Result<TlsAcceptor> {
    #[cfg_attr(not(target_os = "windows"), allow(unused_mut))]
    let mut provider = rustls::crypto::aws_lc_rs::default_provider();
    // Without TCP_MAXSEG on Windows, drop post-quantum hybrid X25519MLKEM768 so the initial TLS
    // ServerHello flight stays below Tailscale's 1280-byte MTU.
    #[cfg(target_os = "windows")]
    provider.kx_groups.retain(|group| group.name() != rustls::NamedGroup::X25519MLKEM768);
    let certificate = rustls::pki_types::CertificateDer::from(identity.certificate.clone());
    let key = rustls::pki_types::PrivateKeyDer::try_from(identity.private_key.clone())
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    let config = rustls::ServerConfig::builder_with_provider(Arc::new(provider))
        .with_safe_default_protocol_versions()
        .map_err(io::Error::other)?
        .with_no_client_auth()
        .with_single_cert(vec![certificate], key)
        .map_err(io::Error::other)?;
    Ok(TlsAcceptor::from(Arc::new(config)))
}

fn limit_segments(stream: &TcpStream) {
    // The system refuses a size above the one it already chose, so a smaller path keeps its own.
    #[cfg(unix)]
    if let Err(error) = SockRef::from(stream).set_tcp_mss(MAX_SEGMENT) {
        tracing::debug!("kept the default segment size: {error}");
    }
    #[cfg(not(unix))]
    let _ = stream;
}

async fn connection(
    core: Arc<Core>,
    tls: TlsAcceptor,
    stream: TcpStream,
    port: u16,
    mut pushed_out: oneshot::Receiver<()>,
    shutdown: CancellationToken,
) {
    let greeted = tokio::select! {
        greeted = timeout(HELLO_TIMEOUT, greet(tls, stream)) => greeted,
        _ = &mut pushed_out => return,
        () = shutdown.cancelled() => return,
    };
    let Ok(Some((mut socket, hello))) = greeted else {
        return;
    };
    let admitted = {
        let core = core.clone();
        tokio::task::spawn_blocking(move || (core.admit(&hello), local_addresses(), hello.image_ids)).await
    };
    let Ok((admitted, addresses, held)) = admitted else {
        return;
    };
    match admitted {
        Ok((device, issued_token)) => {
            // Admitted: no longer counted among the connections that can be pushed out.
            drop(pushed_out);
            let welcome = proto::Welcome {
                desktop_name: core.desktop_name.clone(),
                issued_token,
                hosts: addresses.iter().map(ToString::to_string).collect(),
                port: port.into(),
            };
            if let Ok(Ok(())) = timeout(SEND_TIMEOUT, socket.send(encode(Body::Welcome(welcome)))).await {
                session(core, socket, device.id, held, shutdown).await;
            }
        }
        Err(reason) => {
            let _ = timeout(SHUTDOWN_GRACE, async {
                let _ = socket.send(encode(Body::Rejected(proto::Rejected { reason: reason.into() }))).await;
                let _ = socket.send(Message::Close(None)).await;
            })
            .await;
        }
    }
}

/// Takes a connection as far as the phone's Hello.
async fn greet(tls: TlsAcceptor, stream: TcpStream) -> Option<(Socket, proto::Hello)> {
    let stream = tls.accept(stream).await.ok()?;
    let mut understood = false;
    // A phone of another version gets a WebSocket that picks no protocol, which is how it learns to ask for an
    // update; a refused upgrade would look to it like a network failure.
    #[allow(clippy::result_large_err)]
    let choose = |request: &Request, mut response: Response| -> Result<Response, ErrorResponse> {
        understood = request
            .headers()
            .get_all(header::SEC_WEBSOCKET_PROTOCOL)
            .iter()
            .filter_map(|offered| offered.to_str().ok())
            .flat_map(|offered| offered.split(','))
            .any(|offered| offered.trim() == SUBPROTOCOL);
        if understood {
            response.headers_mut().insert(header::SEC_WEBSOCKET_PROTOCOL, HeaderValue::from_static(SUBPROTOCOL));
        }
        Ok(response)
    };
    let limits = WebSocketConfig::default().max_message_size(Some(MAX_MESSAGE)).max_frame_size(Some(MAX_MESSAGE));
    let mut socket = accept_hdr_async_with_config(stream, choose, Some(limits)).await.ok()?;
    if !understood {
        return None;
    }
    loop {
        match socket.next().await?.ok()? {
            Message::Binary(bytes) => {
                return match proto::PhoneMessage::decode(bytes).ok()?.body? {
                    phone_message::Body::Hello(hello) => Some((socket, hello)),
                    phone_message::Body::Press(_) => None,
                };
            }
            Message::Close(_) => return None,
            _ => {}
        }
    }
}

async fn session(core: Arc<Core>, socket: Socket, device_id: String, held: Vec<String>, shutdown: CancellationToken) {
    let guard = core.open_session(device_id);
    let closed = guard.session.closed.clone();
    let (mut sink, mut stream) = socket.split();
    // Only the results are waited for here; the presses themselves outlive the session.
    let mut results = JoinSet::new();
    let mut shown = core.shown();
    shown.mark_changed();
    let mut sent: HashSet<String> = held.into_iter().collect();
    let mut deadline = Instant::now() + IDLE_TIMEOUT;
    loop {
        let body = tokio::select! {
            () = closed.cancelled() => break,
            () = shutdown.cancelled() => break,
            () = sleep_until(deadline) => break,
            changed = shown.changed() => {
                if changed.is_err() {
                    break;
                }
                let Some(current) = shown.borrow_and_update().clone() else {
                    continue;
                };
                Body::ShowProfile(show_profile(&current, &mut sent))
            }
            Some(Ok(result)) = results.join_next() => Body::PressResult(result),
            incoming = stream.next() => {
                deadline = Instant::now() + IDLE_TIMEOUT;
                match incoming {
                    Some(Ok(Message::Binary(bytes))) => {
                        if let Ok(proto::PhoneMessage { body: Some(phone_message::Body::Press(press)) }) = proto::PhoneMessage::decode(bytes) {
                            let outcome = core.press(press.button_id);
                            results.spawn(async move {
                                let outcome = outcome.await;
                                proto::PressResult {
                                    press_id: press.press_id,
                                    ok: outcome.is_ok(),
                                    error_message: outcome.err().unwrap_or_default(),
                                }
                            });
                        }
                        continue;
                    }
                    Some(Ok(Message::Close(_)) | Err(_)) | None => break,
                    Some(Ok(_)) => continue,
                }
            }
        };
        // A phone that stopped reading must not keep its session from being closed.
        let sent = tokio::select! {
            () = closed.cancelled() => break,
            () = shutdown.cancelled() => break,
            sent = timeout(SEND_TIMEOUT, sink.send(encode(body))) => sent,
        };
        if !matches!(sent, Ok(Ok(()))) {
            break;
        }
    }
    let _ = timeout(SHUTDOWN_GRACE, sink.send(Message::Close(None))).await;
}

/// The profile with the images the phone does not have yet, which `sent` keeps track of.
fn show_profile(shown: &Shown, sent: &mut HashSet<String>) -> proto::ShowProfile {
    let images = shown
        .images
        .iter()
        .filter(|(id, _)| sent.insert((*id).clone()))
        .map(|(id, image)| (id.clone(), image.clone()))
        .collect();
    proto::ShowProfile { profile: Some(shown.profile.clone()), images, grid: Some(shown.grid) }
}

fn encode(body: Body) -> Message {
    Message::Binary(proto::DesktopMessage { body: Some(body) }.encode_to_vec().into())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn accepted_connections_send_small_segments() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let (accepted, _client) = tokio::join!(listener.accept(), TcpStream::connect(address));
        let stream = accepted.unwrap().0;
        limit_segments(&stream);
        assert!(SockRef::from(&stream).tcp_mss().unwrap() <= MAX_SEGMENT);
    }
}
