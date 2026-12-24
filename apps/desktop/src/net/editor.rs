use std::{collections::BTreeMap, convert::Infallible, net::Ipv4Addr, sync::Arc, time::Duration};

use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{
        IntoResponse, Response,
        sse::{Event, KeepAlive, Sse},
    },
    routing::{delete, get, post, put},
};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use futures_util::stream;
use qrcode::{QrCode, render::svg};
use rust_embed::RustEmbed;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::sync::{broadcast::error::RecvError, oneshot};
use tokio_util::sync::CancellationToken;
use ts_rs::TS;

use crate::{
    core::{
        app::{self, ConfigError, Core, DeviceInfo, Preview},
        config::{Config, Icon},
    },
    media::{icons, images},
    net::server::PhoneStatus,
    os::{Pick, Platform},
};

pub const KEY_HEADER: &str = "x-editor-key";
const UPLOAD_LIMIT: usize = 32 * 1024 * 1024;
const SECURITY_HEADERS: [(&str, &str); 4] = [
    (
        "content-security-policy",
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    ),
    ("x-content-type-options", "nosniff"),
    ("referrer-policy", "no-referrer"),
    ("cache-control", "no-store"),
];

pub type Picker = Arc<dyn Fn(Pick) -> oneshot::Receiver<Option<String>> + Send + Sync>;
pub type OpensAtLogin = Arc<dyn Fn() -> bool + Send + Sync>;
pub type SetOpensAtLogin = Arc<dyn Fn(bool) -> Result<(), String> + Send + Sync>;
pub type RequestPermission = Arc<dyn Fn() + Send + Sync>;
pub type CheckForUpdates = Arc<dyn Fn() + Send + Sync>;

#[derive(Clone, Default)]
pub struct HostHooks {
    pub picker: Option<Picker>,
    pub opens_at_login: Option<OpensAtLogin>,
    pub set_opens_at_login: Option<SetOpensAtLogin>,
    pub request_permission: Option<RequestPermission>,
    pub check_for_updates: Option<CheckForUpdates>,
    pub native_window: bool,
}

#[derive(RustEmbed)]
#[folder = "editor/dist"]
#[allow_missing = true]
struct Assets;

#[derive(Clone)]
struct Editor {
    core: Arc<Core>,
    key_hash: [u8; 32],
    host: Arc<str>,
    phone: PhoneStatus,
    hooks: HostHooks,
}

pub struct Running {
    pub port: u16,
    pub key: String,
}

impl Running {
    pub fn url(&self, screen: Option<&str>) -> String {
        let screen = screen.map(|screen| format!("&screen={screen}")).unwrap_or_default();
        format!("http://127.0.0.1:{}/#key={}{screen}", self.port, self.key)
    }

    pub fn native_url(&self, screen: Option<&str>) -> String {
        let screen = screen.map(|screen| format!("&screen={screen}")).unwrap_or_default();
        format!("http://127.0.0.1:{}/#key={}&native=1{screen}", self.port, self.key)
    }
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct EditorState {
    pub config: Arc<Config>,
    #[ts(type = "number")]
    pub revision: u64,
    /// The file that keeps a config which could not be read, while the blank one in its place is unchanged.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub recovered_from: Option<String>,
    pub previews: BTreeMap<String, Preview>,
    pub desktop_name: String,
    pub platform: Platform,
    pub active_profile_id: String,
    pub can_post_events: bool,
    pub opens_at_login: bool,
    pub native_window: bool,
    pub available_update: Option<String>,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct RunOutcome {
    pub output: Option<String>,
}

#[derive(Deserialize, TS)]
#[ts(export)]
pub struct MirrorRequest {
    pub profile_id: Option<String>,
}

#[derive(Deserialize, TS)]
#[ts(export)]
pub struct SettingsUpdate {
    pub opens_at_login: Option<bool>,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct EditorSettings {
    pub opens_at_login: bool,
    pub can_post_events: bool,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct PairingQr {
    pub url: String,
    #[ts(type = "number")]
    pub expires_at: u64,
    pub svg: String,
}

#[derive(Deserialize, TS)]
#[ts(export)]
pub struct PickRequest {
    pub kind: Pick,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct Picked {
    pub path: Option<String>,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct Uploaded {
    pub path: String,
    /// Opaque pictures are photos, which cover their key; ones with transparent parts are icons.
    pub opaque: bool,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct Problem {
    pub error: String,
}

/// What a backup holds: the config and the uploaded pictures it uses, by file name, in base64.
#[derive(Serialize)]
struct Backup<'a> {
    #[serde(flatten)]
    config: &'a Config,
    images: BTreeMap<String, String>,
}

pub async fn start(
    core: Arc<Core>,
    phone: PhoneStatus,
    hooks: HostHooks,
    shutdown: CancellationToken,
) -> std::io::Result<Running> {
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let port = listener.local_addr()?.port();
    let key = hex::encode(rand::random::<[u8; 32]>());
    let editor =
        Editor { core, key_hash: Sha256::digest(&key).into(), host: format!("127.0.0.1:{port}").into(), phone, hooks };
    let app = router(editor);
    tokio::spawn(async move {
        if let Err(error) = axum::serve(listener, app).with_graceful_shutdown(shutdown.cancelled_owned()).await {
            tracing::error!("editor server stopped: {error}");
        }
    });
    Ok(Running { port, key })
}

fn router(editor: Editor) -> Router {
    let api = Router::new()
        .route("/state", get(state))
        .route("/events", get(events))
        .route("/config", put(update_config))
        .route("/backup", get(backup))
        .route("/icons", get(builtin_icons))
        .route("/images", post(upload).layer(DefaultBodyLimit::max(UPLOAD_LIMIT)))
        .route("/devices", get(devices))
        .route("/devices/{id}", delete(remove_device))
        .route("/pairing", post(start_pairing).delete(cancel_pairing))
        .route("/pick", post(pick))
        .route("/apps", get(running_apps))
        .route("/apps/installed", get(installed_apps))
        .route("/app-icon", get(app_icon))
        .route("/run/{id}", post(run_with_output))
        .route("/mirror", put(mirror))
        .route("/settings", put(update_settings))
        .route("/permission", post(request_permission))
        .route("/update", post(trigger_update))
        .route("/shortcuts", get(shortcuts))
        .route_layer(middleware::from_fn_with_state(editor.clone(), require_key))
        .route("/images/{id}", get(image));
    Router::new()
        .nest("/api", api)
        .fallback(asset)
        .layer(middleware::from_fn_with_state(editor.clone(), require_host))
        .with_state(editor)
}

async fn require_host(State(editor): State<Editor>, request: Request, next: Next) -> Response {
    let host = request.headers().get(header::HOST).and_then(|host| host.to_str().ok());
    if host != Some(&*editor.host) {
        return StatusCode::MISDIRECTED_REQUEST.into_response();
    }
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    for (name, value) in SECURITY_HEADERS {
        headers.entry(name).or_insert(HeaderValue::from_static(value));
    }
    response
}

async fn require_key(State(editor): State<Editor>, request: Request, next: Next) -> Response {
    let key = request.headers().get(KEY_HEADER).map(|key| Sha256::digest(key.as_bytes()));
    if key.is_some_and(|key| key[..] == editor.key_hash) {
        next.run(request).await
    } else {
        StatusCode::UNAUTHORIZED.into_response()
    }
}

async fn asset(uri: Uri) -> Response {
    let path = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        path => path,
    };
    match Assets::get(path) {
        Some(file) => {
            let cache = if path.starts_with("assets/") { "public, max-age=31536000, immutable" } else { "no-cache" };
            (
                [
                    (header::CONTENT_TYPE, file.metadata.mimetype().to_owned()),
                    (header::CACHE_CONTROL, cache.to_owned()),
                ],
                file.data,
            )
                .into_response()
        }
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

fn editor_state(editor: &Editor, (config, revision): (Arc<Config>, u64)) -> EditorState {
    EditorState {
        previews: editor.core.previews(&config),
        revision,
        recovered_from: editor.core.recovered_from(),
        config,
        desktop_name: editor.core.desktop_name.clone(),
        platform: editor.core.os.platform(),
        active_profile_id: editor.core.active_profile_id(),
        can_post_events: editor.core.os.can_post_events(),
        opens_at_login: editor.hooks.opens_at_login.as_ref().is_some_and(|get| get()),
        native_window: editor.hooks.native_window,
        available_update: editor.core.available_update(),
    }
}

async fn state(State(editor): State<Editor>) -> Response {
    let saved = editor.core.saved_config();
    match blocking(move || editor_state(&editor, saved)).await {
        Ok(state) => Json(state).into_response(),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn events(State(editor): State<Editor>) -> Sse<impl futures_util::Stream<Item = Result<Event, Infallible>>> {
    let rx = editor.core.subscribe_events();
    let stream = stream::unfold(rx, |mut rx| async move {
        loop {
            match rx.recv().await {
                Ok(event) => {
                    if let Ok(json) = serde_json::to_string(&event) {
                        return Some((Ok(Event::default().data(json)), rx));
                    }
                }
                Err(RecvError::Lagged(_)) => continue,
                Err(RecvError::Closed) => return None,
            }
        }
    });
    Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(15)))
}

/// Saves a config made from the revision that `If-Match` names, as `"3"`.
async fn update_config(State(editor): State<Editor>, headers: HeaderMap, Json(config): Json<Config>) -> Response {
    let Some(expected) = headers.get(header::IF_MATCH) else {
        return problem(StatusCode::PRECONDITION_REQUIRED, "If-Match is missing".into());
    };
    let revision = expected
        .to_str()
        .ok()
        .and_then(|value| value.strip_prefix('"')?.strip_suffix('"')?.parse().ok())
        .unwrap_or_default();
    match blocking(move || match editor.core.update_config(config, revision) {
        Ok(saved) => Json(editor_state(&editor, saved)).into_response(),
        Err(error) => {
            let status = match error {
                ConfigError::Invalid(_) => StatusCode::UNPROCESSABLE_ENTITY,
                ConfigError::Stale => StatusCode::CONFLICT,
                ConfigError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
            };
            problem(status, error.to_string())
        }
    })
    .await
    {
        Ok(response) => response,
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn backup(State(editor): State<Editor>) -> Response {
    match blocking(move || {
        let config = editor.core.config();
        let mut images = BTreeMap::new();
        app::for_each_button(&config, &mut |button| {
            if let Some(Icon::Image { path, .. }) = &button.icon
                && let Some(name) = std::path::Path::new(path).file_name().and_then(|name| name.to_str())
                && let Ok(picture) = std::fs::read(editor.core.paths.root.join(path))
            {
                images.insert(name.to_owned(), BASE64.encode(picture));
            }
        });
        let disposition = (header::CONTENT_DISPOSITION, r#"attachment; filename="OpenStreamDeck-backup.json""#);
        ([disposition], Json(Backup { config: &config, images })).into_response()
    })
    .await
    {
        Ok(response) => response,
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn builtin_icons() -> Response {
    ([(header::CACHE_CONTROL, "private, max-age=86400")], Json(icons::all())).into_response()
}

async fn image(State(editor): State<Editor>, Path(id): Path<String>) -> Response {
    match editor.core.image(&id) {
        Some(image) => (
            [(header::CONTENT_TYPE, image.media_type), (header::CACHE_CONTROL, "private, max-age=31536000, immutable")],
            image.data,
        )
            .into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn upload(State(editor): State<Editor>, body: Bytes) -> Response {
    match blocking(move || match app::store_image(&editor.core.paths.root, &body) {
        Ok((path, opaque)) => Json(Uploaded { path, opaque }).into_response(),
        Err(error) => problem(StatusCode::UNPROCESSABLE_ENTITY, error.to_string()),
    })
    .await
    {
        Ok(response) => response,
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn devices(State(editor): State<Editor>) -> Json<Vec<DeviceInfo>> {
    Json(editor.core.devices())
}

async fn remove_device(State(editor): State<Editor>, Path(id): Path<String>) -> Response {
    match editor.core.remove_device(&id) {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => StatusCode::NOT_FOUND.into_response(),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    }
}

async fn start_pairing(State(editor): State<Editor>) -> Response {
    let Ok(phone_port) = editor.phone.borrow().as_ref().copied() else {
        let port = editor.core.config().port();
        return problem(StatusCode::SERVICE_UNAVAILABLE, editor.core.lang.port_in_use(port));
    };
    let pairing = editor.core.start_pairing(phone_port);
    match QrCode::new(&pairing.url) {
        Ok(code) => {
            let svg = code
                .render::<svg::Color>()
                .min_dimensions(256, 256)
                .dark_color(svg::Color("#000000"))
                .light_color(svg::Color("#ffffff"))
                .build();
            Json(PairingQr { url: pairing.url, expires_at: pairing.expires_at, svg }).into_response()
        }
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    }
}

async fn cancel_pairing(State(editor): State<Editor>) -> StatusCode {
    editor.core.cancel_pairing();
    StatusCode::NO_CONTENT
}

async fn pick(State(editor): State<Editor>, Json(request): Json<PickRequest>) -> Response {
    let Some(picker) = editor.hooks.picker else {
        return StatusCode::NOT_IMPLEMENTED.into_response();
    };
    Json(Picked { path: picker(request.kind).await.ok().flatten() }).into_response()
}

async fn running_apps(State(editor): State<Editor>) -> Response {
    match blocking(move || editor.core.os.running_apps()).await {
        Ok(apps) => Json(apps).into_response(),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn installed_apps(State(editor): State<Editor>) -> Response {
    match blocking(move || editor.core.os.installed_apps()).await {
        Ok(apps) => Json(apps).into_response(),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

#[derive(Deserialize)]
struct IconQuery {
    path: String,
    size: Option<u32>,
}

async fn app_icon(State(editor): State<Editor>, Query(query): Query<IconQuery>) -> Response {
    let size = query.size.unwrap_or(64).clamp(16, 256);
    match blocking(move || editor.core.os.app_icon(&query.path, size).map(|image| images::encode(&image))).await {
        Ok(Some(png)) => ([(header::CONTENT_TYPE, "image/png"), (header::CACHE_CONTROL, "private, max-age=3600")], png)
            .into_response(),
        Ok(None) => StatusCode::NOT_FOUND.into_response(),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn run_with_output(State(editor): State<Editor>, Path(id): Path<String>) -> Response {
    match editor.core.run_with_output(id).await {
        Ok(output) => Json(RunOutcome { output }).into_response(),
        Err(message) => problem(StatusCode::UNPROCESSABLE_ENTITY, message),
    }
}

async fn mirror(State(editor): State<Editor>, Json(request): Json<MirrorRequest>) -> StatusCode {
    editor.core.set_preview_profile(request.profile_id);
    StatusCode::NO_CONTENT
}

async fn update_settings(State(editor): State<Editor>, Json(update): Json<SettingsUpdate>) -> Response {
    if let Some(enabled) = update.opens_at_login
        && let Some(setter) = &editor.hooks.set_opens_at_login
        && let Err(error) = setter(enabled)
    {
        return problem(StatusCode::INTERNAL_SERVER_ERROR, error);
    }
    let opens_at_login = editor.hooks.opens_at_login.as_ref().is_some_and(|get| get());
    let can_post_events = editor.core.os.can_post_events();
    Json(EditorSettings { opens_at_login, can_post_events }).into_response()
}

async fn request_permission(State(editor): State<Editor>) -> StatusCode {
    if let Some(request) = &editor.hooks.request_permission {
        request();
        StatusCode::NO_CONTENT
    } else {
        StatusCode::NOT_IMPLEMENTED
    }
}

async fn trigger_update(State(editor): State<Editor>) -> StatusCode {
    if let Some(check) = &editor.hooks.check_for_updates {
        check();
        StatusCode::NO_CONTENT
    } else {
        StatusCode::NOT_IMPLEMENTED
    }
}

async fn shortcuts(State(editor): State<Editor>) -> Response {
    match blocking(move || editor.core.os.shortcuts()).await {
        Ok(list) => Json(list).into_response(),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

fn problem(status: StatusCode, error: String) -> Response {
    (status, Json(Problem { error })).into_response()
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tokio::task::spawn_blocking(work).await.map_err(|error| format!("worker failed: {error}"))
}
