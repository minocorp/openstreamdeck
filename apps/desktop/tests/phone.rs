mod common;

#[cfg(unix)]
use std::path::Path;
use std::{net::TcpListener, sync::Arc, time::Duration};

use futures_util::{SinkExt, StreamExt};
use openstreamdeck::{
    core::{
        app::{Core, local_addresses, store_image},
        config::{Action, Button, Config, Grid, Icon},
    },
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
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    time::timeout,
};
use tokio_rustls::TlsConnector;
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

fn pinned(fingerprint: &str) -> rustls::ClientConfig {
    let provider = Arc::new(aws_lc_rs::default_provider());
    rustls::ClientConfig::builder_with_provider(provider.clone())
        .with_safe_default_protocol_versions()
        .unwrap()
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(Pinned { fingerprint: fingerprint.to_owned(), provider }))
        .with_no_client_auth()
}

struct Desktop {
    core: Arc<Core>,
    recorder: Arc<common::Recorder>,
    port: u16,
    directory: tempfile::TempDir,
}

impl Desktop {
    async fn start() -> Desktop {
        let directory = tempfile::tempdir().unwrap();
        let (core, recorder) = common::core(directory.path());
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(phone::serve(core.clone(), listener, CancellationToken::new()));
        core.shown().wait_for(Option::is_some).await.unwrap();
        Desktop { core, recorder, port, directory }
    }

    async fn connect_with(
        &self,
        fingerprint: &str,
        subprotocol: Option<&str>,
    ) -> Result<Socket, tokio_tungstenite::tungstenite::Error> {
        let tls = pinned(fingerprint);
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

    /// Saves a config that changes what phones show, and waits until it does.
    async fn show(&self, config: Config) {
        let mut shown = self.core.shown();
        common::save(&self.core, config);
        shown.changed().await.unwrap();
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
        phone_message::Body::Hello(proto::Hello {
            device_name: "Test iPhone".into(),
            credential: Some(credential),
            ..Default::default()
        }),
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
    common::save(&desktop.core, config.clone());
    config.profiles[0].pages[0].buttons[0].title = "Shot".into();
    common::save(&desktop.core, config.clone());
    let edited = show_profile(&mut socket).await;
    assert_eq!(edited.profile.as_ref().unwrap().pages[0].buttons[0].title, "Shot");
    assert!(edited.images.is_empty());

    config.profiles[0].pages[0].buttons[0].background_color = Some(openstreamdeck::core::config::Color(0xFFCC00));
    common::save(&desktop.core, config);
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
    assert!(desktop.connect_with(&desktop.core.identity.fingerprint(), Some("deck.v1")).await.is_err());
    let mut no_version = desktop.connect_with(&desktop.core.identity.fingerprint(), None).await.unwrap();
    assert_eq!(receive(&mut no_version).await, None);
}

#[tokio::test]
async fn shows_larger_grids() {
    let desktop = Desktop::start().await;
    let mut config = common::config();
    config.grid = openstreamdeck::core::config::Grid { columns: 8, rows: 4 };
    config.profiles[0].pages[0].buttons[2].slot = 13;
    desktop.show(config).await;
    let (mut socket, _) = pair(&desktop).await;
    let show = show_profile(&mut socket).await;
    assert_eq!(show.grid, Some(proto::GridSize { columns: 8, rows: 4 }));
    assert_eq!(show.profile.unwrap().pages[0].buttons[2].slot, 13);
}

#[tokio::test]
async fn tells_phones_where_it_is_and_skips_images_they_hold() {
    let desktop = Desktop::start().await;
    let (mut socket, token) = pair(&desktop).await;
    let mut held: Vec<String> = show_profile(&mut socket).await.images.into_keys().collect();
    let missing = held.pop().unwrap();

    let mut again = desktop.connect().await;
    let hello =
        proto::Hello { device_name: "Test iPhone".into(), credential: Some(Credential::Token(token)), image_ids: held };
    send(&mut again, phone_message::Body::Hello(hello)).await;
    let Some(Body::Welcome(welcome)) = receive(&mut again).await else { panic!("expected Welcome") };
    assert_eq!(welcome.port, u32::from(desktop.port));
    let addresses: Vec<String> = local_addresses().iter().map(ToString::to_string).collect();
    assert_eq!(welcome.hosts, addresses);
    assert_eq!(show_profile(&mut again).await.images.into_keys().collect::<Vec<_>>(), [missing]);
}

fn with_keys(actions: impl IntoIterator<Item = Action>) -> Config {
    let mut config = common::config();
    config.profiles[0].pages[0].buttons = actions
        .into_iter()
        .zip(0..)
        .map(|(action, slot)| Button {
            id: format!("key{slot}"),
            slot,
            title: String::new(),
            icon: None,
            background_color: None,
            action: Some(action),
            folder: None,
        })
        .collect();
    config
}

fn shell(command: String) -> Action {
    Action::Shell { command, working_directory: None }
}

#[cfg(unix)]
async fn appears(path: &Path) {
    timeout(Duration::from_secs(10), async {
        while !path.exists() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("{} never appeared", path.display()));
}

#[cfg(unix)]
#[tokio::test]
async fn a_pressed_command_runs_to_its_end_after_the_phone_leaves() {
    let desktop = Desktop::start().await;
    let started = desktop.directory.path().join("started");
    let finished = desktop.directory.path().join("finished");
    let command = format!("touch '{}'; sleep 1; touch '{}'", started.display(), finished.display());
    desktop.show(with_keys([Action::Steps { steps: vec![shell(command)] }])).await;
    let (mut socket, _) = pair(&desktop).await;
    send(&mut socket, phone_message::Body::Press(proto::Press { press_id: 1, button_id: "key0".into() })).await;
    appears(&started).await;
    socket.close(None).await.unwrap();
    drop(socket);
    let mut sessions = desktop.core.sessions();
    sessions.wait_for(Vec::is_empty).await.unwrap();
    appears(&finished).await;
}

#[cfg(unix)]
#[tokio::test]
async fn commands_that_never_end_do_not_hold_up_later_presses() {
    let desktop = Desktop::start().await;
    // Ends once the test's folder is gone.
    let forever = format!("while [ -d '{}' ]; do sleep 0.1; done", desktop.directory.path().display());
    desktop.show(with_keys([shell(forever), shell("true".into())])).await;
    let (mut socket, _) = pair(&desktop).await;
    show_profile(&mut socket).await;
    for press_id in 0..40 {
        send(&mut socket, phone_message::Body::Press(proto::Press { press_id, button_id: "key0".into() })).await;
    }
    assert_eq!(
        press(&mut socket, 100, "key1").await,
        proto::PressResult { press_id: 100, ok: true, error_message: String::new() }
    );
}

#[tokio::test]
async fn runs_steps_in_order_up_to_the_first_failure() {
    let desktop = Desktop::start().await;
    let text = |text: &str| Action::Text { text: text.into() };
    let steps = |steps| Action::Steps { steps };
    desktop
        .show(with_keys([
            steps(vec![text("one"), Action::Wait { milliseconds: 300 }, text("two")]),
            steps(vec![text("one"), shell("exit 3".into()), text("never")]),
        ]))
        .await;
    let (mut socket, _) = pair(&desktop).await;
    show_profile(&mut socket).await;

    let started = std::time::Instant::now();
    assert!(press(&mut socket, 1, "key0").await.ok);
    assert!(started.elapsed() >= Duration::from_millis(300));
    assert_eq!(desktop.recorder.take(), ["text one", "text two"]);

    assert_eq!(press(&mut socket, 2, "key1").await.error_message, "Step 2: Exited with 3");
    assert_eq!(desktop.recorder.take(), ["text one"]);
}

#[tokio::test]
async fn the_microphone_key_follows_the_microphone() {
    let desktop = Desktop::start().await;
    desktop.show(with_keys([Action::MicMute])).await;
    let (mut socket, _) = pair(&desktop).await;
    let key = |show: proto::ShowProfile| show.profile.unwrap().pages[0].buttons[0].clone();
    let next_key = async |socket: &mut Socket, title: &str| loop {
        if let Some(Body::ShowProfile(show)) = receive(socket).await
            && key(show.clone()).title == title
        {
            break key(show);
        }
    };
    show_profile(&mut socket).await;

    assert_eq!(press(&mut socket, 1, "key0").await.error_message, "No microphone");

    *desktop.recorder.microphone.lock().unwrap() = Some(false);
    send(&mut socket, phone_message::Body::Press(proto::Press { press_id: 2, button_id: "key0".into() })).await;
    let muted = next_key(&mut socket, "Mic Off").await;
    assert!(muted.background_color.is_some());
    assert_eq!(desktop.recorder.take(), ["microphone muted true"]);

    // Changed somewhere else, which only polling can notice.
    *desktop.recorder.microphone.lock().unwrap() = Some(false);
    assert_eq!(next_key(&mut socket, "Mic On").await.background_color, None);
}

#[tokio::test]
async fn a_phone_that_stops_reading_can_still_be_removed() {
    let desktop = Desktop::start().await;
    let (socket, _) = pair(&desktop).await;
    // More than the network holds for a phone that does not read.
    let mut config = common::config();
    config.profiles[0].pages[0].buttons = (0..24)
        .map(|slot| {
            let noise = image::RgbaImage::from_fn(256, 256, |_, _| image::Rgba(rand::random()));
            let mut png = std::io::Cursor::new(Vec::new());
            noise.write_to(&mut png, image::ImageFormat::Png).unwrap();
            let (path, _) = store_image(desktop.directory.path(), png.get_ref()).unwrap();
            Button {
                id: format!("b_{slot}"),
                slot,
                title: String::new(),
                icon: Some(Icon::Image { path, fill: true }),
                background_color: None,
                action: None,
                folder: None,
            }
        })
        .collect();
    config.grid = Grid { columns: 8, rows: 3 };
    desktop.show(config).await;
    tokio::time::sleep(Duration::from_millis(300)).await;

    let device = desktop.core.devices().remove(0);
    desktop.core.remove_device(&device.id).unwrap();
    let mut sessions = desktop.core.sessions();
    timeout(Duration::from_secs(4), sessions.wait_for(Vec::is_empty)).await.expect("its session ended").unwrap();
    drop(socket);
}

#[tokio::test]
async fn silent_connections_neither_pile_up_nor_keep_a_phone_out() {
    let desktop = Desktop::start().await;
    let mut silent = Vec::new();
    for _ in 0..100 {
        silent.push(TcpStream::connect(("127.0.0.1", desktop.port)).await.unwrap());
    }
    let (mut socket, _) = pair(&desktop).await;
    show_profile(&mut socket).await;
    let mut still_open = 0;
    for mut stream in silent {
        // An open connection has nothing to read; a closed one ends at once.
        if timeout(Duration::from_millis(20), stream.read(&mut [0])).await.is_err() {
            still_open += 1;
        }
    }
    assert!(still_open <= 32, "{still_open} silent connections are still open");
}

#[tokio::test]
async fn one_deadline_covers_everything_up_to_hello() {
    let desktop = Desktop::start().await;
    let tls = TlsConnector::from(Arc::new(pinned(&desktop.core.identity.fingerprint())));
    let connect = async || {
        let stream = TcpStream::connect(("127.0.0.1", desktop.port)).await.unwrap();
        tls.connect(ServerName::from(std::net::IpAddr::from([127, 0, 0, 1])), stream).await.unwrap()
    };
    let mut no_request = connect().await;
    let mut half_a_request = connect().await;
    half_a_request.write_all(b"GET / HTTP/1.1\r\nHost: x\r\n").await.unwrap();
    let mut no_hello = desktop.connect().await;
    // Past the deadline, give or take what `receive` itself waits.
    tokio::time::sleep(Duration::from_secs(8)).await;
    let (mut first, mut second) = ([0], [0]);
    let all = async {
        drop(tokio::join!(no_request.read(&mut first), half_a_request.read(&mut second), receive(&mut no_hello)))
    };
    timeout(Duration::from_secs(4), all).await.expect("the desktop gave up on all three");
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
