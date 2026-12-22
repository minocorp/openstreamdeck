mod common;

use std::{net::TcpListener, sync::Arc, time::Duration};

use futures_util::{SinkExt, StreamExt};
use openstreamdeck::{
    core::app::Core,
    net::{
        phone,
        proto::{self, desktop_message::Body, hello::Credential, phone_message, rejected::Reason},
    },
};
use prost::Message as _;
use rustls::{
    DigitallySignedStruct, SignatureScheme,
    client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier},
    crypto::{CryptoProvider, aws_lc_rs},
    pki_types::{CertificateDer, ServerName, UnixTime},
};
use sha2::{Digest, Sha256};
use tokio::{net::TcpStream, time::timeout};
use tokio_tungstenite::{
    Connector, MaybeTlsStream, WebSocketStream, connect_async_tls_with_config,
    tungstenite::{
        Error, Message,
        client::IntoClientRequest,
        error::{ProtocolError, SubProtocolError},
        http::HeaderValue,
    },
};
use tokio_util::sync::CancellationToken;

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

#[derive(Debug)]
struct Pinned {
    fingerprint: String,
    provider: Arc<CryptoProvider>,
}

impl ServerCertVerifier for Pinned {
    fn verify_server_cert(
        &self,
        certificate: &CertificateDer<'_>,
        _: &[CertificateDer<'_>],
        _: &ServerName<'_>,
        _: &[u8],
        _: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        if hex::encode(Sha256::digest(certificate)) == self.fingerprint {
            Ok(ServerCertVerified::assertion())
        } else {
            Err(rustls::Error::General("fingerprint mismatch".into()))
        }
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        certificate: &CertificateDer<'_>,
        signature: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(
            message,
            certificate,
            signature,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        certificate: &CertificateDer<'_>,
        signature: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(
            message,
            certificate,
            signature,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider.signature_verification_algorithms.supported_schemes()
    }
}

struct Desktop {
    core: Arc<Core>,
    recorder: Arc<common::Recorder>,
    port: u16,
    _directory: tempfile::TempDir,
}

impl Desktop {
    async fn start() -> Desktop {
        let directory = tempfile::tempdir().unwrap();
        let (core, recorder) = common::core(directory.path());
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(phone::serve(core.clone(), listener, CancellationToken::new()));
        Desktop { core, recorder, port, _directory: directory }
    }

    async fn connect_with(
        &self,
        fingerprint: &str,
        subprotocol: Option<&str>,
    ) -> Result<Socket, tokio_tungstenite::tungstenite::Error> {
        let provider = Arc::new(aws_lc_rs::default_provider());
        let tls = rustls::ClientConfig::builder_with_provider(provider.clone())
            .with_safe_default_protocol_versions()
            .unwrap()
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(Pinned { fingerprint: fingerprint.to_owned(), provider }))
            .with_no_client_auth();
        let mut request = format!("wss://127.0.0.1:{}/", self.port).into_client_request().unwrap();
        if let Some(subprotocol) = subprotocol {
            request.headers_mut().insert("sec-websocket-protocol", HeaderValue::from_str(subprotocol).unwrap());
        }
        connect_async_tls_with_config(request, None, false, Some(Connector::Rustls(Arc::new(tls))))
            .await
            .map(|(socket, _)| socket)
    }

    async fn connect(&self) -> Socket {
        self.connect_with(&self.core.identity.fingerprint(), Some(phone::SUBPROTOCOL)).await.unwrap()
    }

    fn pairing_code(&self) -> String {
        let url = self.core.start_pairing(self.port).url;
        url.split("code=").nth(1).unwrap().to_owned()
    }
}

async fn send(socket: &mut Socket, body: phone_message::Body) {
    socket.send(Message::binary(proto::PhoneMessage { body: Some(body) }.encode_to_vec())).await.unwrap();
}

async fn hello(socket: &mut Socket, credential: Credential) {
    send(
        socket,
        phone_message::Body::Hello(proto::Hello { device_name: "Test iPhone".into(), credential: Some(credential) }),
    )
    .await;
}

async fn receive(socket: &mut Socket) -> Option<Body> {
    loop {
        match timeout(Duration::from_secs(5), socket.next()).await.expect("desktop answers in time")? {
            Ok(Message::Binary(bytes)) => return proto::DesktopMessage::decode(bytes).unwrap().body,
            Ok(Message::Close(_)) | Err(_) => return None,
            Ok(_) => {}
        }
    }
}

async fn pair(desktop: &Desktop) -> (Socket, String) {
    let mut socket = desktop.connect().await;
    hello(&mut socket, Credential::PairingCode(desktop.pairing_code())).await;
    let Some(Body::Welcome(welcome)) = receive(&mut socket).await else { panic!("expected Welcome") };
    assert_eq!(welcome.desktop_name, "Test Mac");
    assert_eq!(welcome.issued_token.len(), 64);
    (socket, welcome.issued_token)
}

async fn show_profile(socket: &mut Socket) -> proto::ShowProfile {
    match receive(socket).await {
        Some(Body::ShowProfile(show)) => show,
        other => panic!("expected ShowProfile, got {other:?}"),
    }
}

async fn press(socket: &mut Socket, press_id: u32, button_id: &str) -> proto::PressResult {
    send(socket, phone_message::Body::Press(proto::Press { press_id, button_id: button_id.into() })).await;
    match receive(socket).await {
        Some(Body::PressResult(result)) => result,
        other => panic!("expected PressResult, got {other:?}"),
    }
}

#[tokio::test]
async fn pairs_shows_the_profile_and_runs_presses() {
    let desktop = Desktop::start().await;
    let (mut socket, _) = pair(&desktop).await;

    let show = show_profile(&mut socket).await;
    let profile = show.profile.unwrap();
    assert_eq!(profile.id, "p_default");
    let buttons = &profile.pages[0].buttons;
    assert_eq!(
        buttons.iter().map(|b| b.id.as_str()).collect::<Vec<_>>(),
        ["b_capture", "b_rocket", "b_exit", "b_media"]
    );
    assert_eq!(buttons[0].background_color, Some(0x1E6EF4));
    assert_eq!(buttons[2].image_id, "");
    assert_eq!(buttons[3].folder.as_ref().unwrap().pages[0].buttons[0].id, "b_play");
    assert_eq!(show.grid, Some(proto::GridSize { columns: 5, rows: 3 }));
    assert!(buttons.iter().all(|button| !button.image_fills));
    assert_eq!(show.images.len(), 4);
    for id in [&buttons[0].image_id, &buttons[1].image_id, &buttons[3].image_id] {
        assert!(show.images[id].starts_with(b"\x89PNG"));
    }

    assert_eq!(
        press(&mut socket, 1, "b_capture").await,
        proto::PressResult { press_id: 1, ok: true, error_message: String::new() }
    );
    assert!(press(&mut socket, 2, "b_play").await.ok);
    assert_eq!(
        desktop.recorder.take(),
        [format!("hotkey {}+shift+4", openstreamdeck::core::keys::META), "media PlayPause".into()]
    );

    let failed = press(&mut socket, 3, "b_rocket").await;
    assert_eq!((failed.press_id, failed.ok, failed.error_message.as_str()), (3, false, "deploy failed"));
    assert_eq!(press(&mut socket, 4, "b_exit").await.error_message, "Exited with 3");
    assert_eq!(press(&mut socket, 5, "b_media").await.error_message, "No action set");
    assert_eq!(press(&mut socket, 6, "missing").await.error_message, "Button not found");
}

#[tokio::test]
async fn sends_changes_and_only_new_images() {
    let desktop = Desktop::start().await;
    let (mut socket, _) = pair(&desktop).await;
    let first = show_profile(&mut socket).await;

    let mut config = common::config();
    config.profiles[1].name = "Renamed".into();
    desktop.core.update_config(config.clone()).unwrap();
    config.profiles[0].pages[0].buttons[0].title = "Shot".into();
    desktop.core.update_config(config.clone()).unwrap();
    let edited = show_profile(&mut socket).await;
    assert_eq!(edited.profile.as_ref().unwrap().pages[0].buttons[0].title, "Shot");
    assert!(edited.images.is_empty());

    config.profiles[0].pages[0].buttons[0].background_color = Some(openstreamdeck::core::config::Color(0xFFCC00));
    desktop.core.update_config(config).unwrap();
    let recolored = show_profile(&mut socket).await;
    let image_id = &recolored.profile.unwrap().pages[0].buttons[0].image_id;
    assert_eq!(recolored.images.keys().collect::<Vec<_>>(), [image_id]);
    assert!(!first.images.contains_key(image_id));

    desktop.core.set_front_app(Some("com.figma.Desktop".into()));
    assert_eq!(show_profile(&mut socket).await.profile.unwrap().id, "p_figma");
    assert!(press(&mut socket, 1, "b_text").await.ok);
    assert_eq!(desktop.recorder.take(), ["text hello"]);
    desktop.core.set_front_app(Some("com.apple.finder".into()));
    assert_eq!(show_profile(&mut socket).await.profile.unwrap().id, "p_default");
}

#[tokio::test]
async fn reconnects_with_tokens_and_rejects_bad_credentials() {
    let desktop = Desktop::start().await;
    let code = desktop.pairing_code();
    let mut socket = desktop.connect().await;
    hello(&mut socket, Credential::PairingCode(code.clone())).await;
    let Some(Body::Welcome(welcome)) = receive(&mut socket).await else { panic!("expected Welcome") };
    drop(socket);

    let mut reused = desktop.connect().await;
    hello(&mut reused, Credential::PairingCode(code)).await;
    assert_eq!(
        receive(&mut reused).await,
        Some(Body::Rejected(proto::Rejected { reason: Reason::PairingCodeInvalid.into() }))
    );
    assert_eq!(receive(&mut reused).await, None);

    let mut returning = desktop.connect().await;
    hello(&mut returning, Credential::Token(welcome.issued_token.clone())).await;
    let Some(Body::Welcome(again)) = receive(&mut returning).await else { panic!("expected Welcome") };
    assert_eq!(again.issued_token, "");
    show_profile(&mut returning).await;

    let mut stranger = desktop.connect().await;
    hello(&mut stranger, Credential::Token("0".repeat(64))).await;
    assert_eq!(
        receive(&mut stranger).await,
        Some(Body::Rejected(proto::Rejected { reason: Reason::TokenInvalid.into() }))
    );
}

#[tokio::test]
async fn revoking_a_device_disconnects_it() {
    let desktop = Desktop::start().await;
    let (mut socket, token) = pair(&desktop).await;
    show_profile(&mut socket).await;
    let devices = desktop.core.devices();
    assert_eq!(devices.len(), 1);
    assert!(devices[0].connected);
    assert_eq!(devices[0].name, "Test iPhone");
    assert_eq!(Core::connected_count(&desktop.core.sessions().borrow()), 1);

    assert!(desktop.core.remove_device(&devices[0].id).unwrap());
    assert_eq!(receive(&mut socket).await, None);
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(Core::connected_count(&desktop.core.sessions().borrow()), 0);

    let mut again = desktop.connect().await;
    hello(&mut again, Credential::Token(token)).await;
    assert_eq!(
        receive(&mut again).await,
        Some(Body::Rejected(proto::Rejected { reason: Reason::TokenInvalid.into() }))
    );
}

#[tokio::test]
async fn refuses_wrong_certificates_and_protocols() {
    let desktop = Desktop::start().await;
    assert!(desktop.connect_with(&"0".repeat(64), Some(phone::SUBPROTOCOL)).await.is_err());
    // The upgrade itself succeeds and picks no protocol, so the phone can tell the versions apart from a network failure.
    let other_version = desktop.connect_with(&desktop.core.identity.fingerprint(), Some("deck.v9")).await;
    assert!(matches!(
        other_version,
        Err(Error::Protocol(ProtocolError::SecWebSocketSubProtocolError(SubProtocolError::NoSubProtocol)))
    ));
    let mut no_version = desktop.connect_with(&desktop.core.identity.fingerprint(), None).await.unwrap();
    assert_eq!(receive(&mut no_version).await, None);
}

#[tokio::test]
async fn shows_larger_grids_and_fits_them_to_older_phones() {
    let desktop = Desktop::start().await;
    let mut config = common::config();
    config.grid = openstreamdeck::core::config::Grid { columns: 8, rows: 4 };
    // Row 1, column 6 on the 8x4 grid: past the five columns an older phone has.
    config.profiles[0].pages[0].buttons[2].slot = 13;
    desktop.core.update_config(config).unwrap();
    let (mut socket, token) = pair(&desktop).await;
    let show = show_profile(&mut socket).await;
    assert_eq!(show.grid, Some(proto::GridSize { columns: 8, rows: 4 }));
    let slots = |show: &proto::ShowProfile| {
        show.profile.as_ref().unwrap().pages[0].buttons.iter().map(|b| (b.id.clone(), b.slot)).collect::<Vec<_>>()
    };
    assert_eq!(
        slots(&show),
        [("b_capture".into(), 0), ("b_rocket".into(), 1), ("b_exit".into(), 13), ("b_media".into(), 3)]
    );
    drop(socket);

    let mut older =
        desktop.connect_with(&desktop.core.identity.fingerprint(), Some(phone::LEGACY_SUBPROTOCOL)).await.unwrap();
    hello(&mut older, Credential::Token(token)).await;
    let Some(Body::Welcome(_)) = receive(&mut older).await else { panic!("expected Welcome") };
    let fitted = show_profile(&mut older).await;
    assert_eq!(slots(&fitted), [("b_capture".into(), 0), ("b_rocket".into(), 1), ("b_media".into(), 3)]);
    assert!(press(&mut older, 1, "b_capture").await.ok);
}

#[tokio::test]
async fn closes_connections_that_never_say_hello() {
    let desktop = Desktop::start().await;
    let mut socket = desktop.connect().await;
    send(&mut socket, phone_message::Body::Press(proto::Press { press_id: 1, button_id: "b_capture".into() })).await;
    assert_eq!(receive(&mut socket).await, None);
    assert!(desktop.recorder.take().is_empty());
}

#[tokio::test]
async fn stops_cleanly_when_shutdown_token_cancels() {
    let directory = tempfile::tempdir().unwrap();
    let (core, _) = common::core(directory.path());
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let shutdown = CancellationToken::new();
    let task = tokio::spawn(phone::serve(core, listener, shutdown.clone()));
    shutdown.cancel();
    let result = timeout(Duration::from_secs(3), task).await.expect("phone server stopped in time").unwrap();
    assert!(result.is_ok());
}
