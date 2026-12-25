use std::{collections::BTreeMap, convert::Infallible, net::Ipv4Addr, sync::Arc, time::Duration};

use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderValue, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{
        IntoResponse, Response,
        sse::{Event, KeepAlive, Sse},
    },
    routing::{delete, get, post, put},
};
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
        config::Config,
        fs::write_atomically,
        portable::{self, BuiltinPreset, ImportPreview, ShareLinkResult},
    },
    host::i18n::Lang,
    media::{icons, images},
    os::{Pick, Platform},
};

pub const KEY_HEADER: &str = "x-editor-key";
const UPLOAD_LIMIT: usize = 32 * 1024 * 1024;
const SAVE_LIMIT: usize = 16 * 1024 * 1024;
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
pub type SavePicker = Arc<dyn Fn(String, String) -> oneshot::Receiver<Option<String>> + Send + Sync>;
pub type OpensAtLogin = Arc<dyn Fn() -> bool + Send + Sync>;
pub type SetOpensAtLogin = Arc<dyn Fn(bool) -> Result<(), String> + Send + Sync>;
pub type RequestPermission = Arc<dyn Fn() + Send + Sync>;
pub type CheckForUpdates = Arc<dyn Fn() + Send + Sync>;

#[derive(Clone, Default)]
pub struct HostHooks {
    pub picker: Option<Picker>,
    pub save_picker: Option<SavePicker>,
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
    phone_port: u16,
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

#[derive(Deserialize, TS)]
#[ts(export)]
pub struct SaveFileRequest {
    pub filename: String,
    pub extension: String,
    pub content: String,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct SaveFileOutcome {
    pub saved: bool,
}

#[derive(Deserialize, TS)]
#[ts(export)]
pub struct ImportTextRequest {
    pub text: String,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct CommitImportOutcome {
    pub images: BTreeMap<String, String>,
}

pub async fn start(core: Arc<Core>, phone_port: u16, picker: Option<Picker>) -> std::io::Result<Running> {
    start_with_hooks(core, phone_port, HostHooks { picker, ..Default::default() }, CancellationToken::new()).await
}

pub async fn start_with_hooks(
    core: Arc<Core>,
    phone_port: u16,
    hooks: HostHooks,
    shutdown: CancellationToken,
) -> std::io::Result<Running> {
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let port = listener.local_addr()?.port();
    let key = hex::encode(rand::random::<[u8; 32]>());
    let editor = Editor {
        core,
        key_hash: Sha256::digest(&key).into(),
        host: format!("127.0.0.1:{port}").into(),
        phone_port,
        hooks,
    };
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
        .route("/icons", get(builtin_icons))
        .route("/images", post(upload).layer(DefaultBodyLimit::max(UPLOAD_LIMIT)))
        .route("/devices", get(devices))
        .route("/devices/{id}", delete(remove_device))
        .route("/pairing", post(start_pairing).delete(cancel_pairing))
        .route("/pick", post(pick))
        .route("/apps", get(running_apps))
        .route("/apps/installed", get(installed_apps))
        .route("/app-icon", get(app_icon))
        .route("/press/{id}", post(press))
        .route("/run/{id}", post(run_with_output))
        .route("/mirror", put(mirror))
        .route("/settings", put(update_settings))
        .route("/permission", post(request_permission))
        .route("/update", post(trigger_update))
        .route("/shortcuts", get(shortcuts))
        .route("/presets", get(presets))
        .route("/profiles/{id}/export", get(export_profile))
        .route("/profiles/{id}/share-link", post(share_profile_link))
        .route("/save-file", post(save_file).layer(DefaultBodyLimit::max(SAVE_LIMIT)))
        .route("/imports/parse", post(parse_import).layer(DefaultBodyLimit::max(UPLOAD_LIMIT)))
        .route("/imports/from-text", post(parse_import_text))
        .route("/imports/pending", get(pending_imports))
        .route("/imports/{id}/commit", post(commit_import))
        .route("/imports/{id}", delete(discard_import))
        .route_layer(middleware::from_fn_with_state(editor.clone(), require_key))
        .route("/images/{id}", get(image))
        .route("/imports/{id}/image", get(staged_import_image));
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

fn editor_state(editor: &Editor, config: Arc<Config>) -> EditorState {
    EditorState {
        previews: editor.core.previews(&config),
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
    let config = editor.core.config();
    match blocking(move || editor_state(&editor, config)).await {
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

async fn update_config(State(editor): State<Editor>, Json(config): Json<Config>) -> Response {
    match blocking(move || match editor.core.update_config(config) {
        Ok(config) => Json(editor_state(&editor, config)).into_response(),
        Err(ConfigError::Invalid(invalid)) => problem(StatusCode::UNPROCESSABLE_ENTITY, invalid.to_string()),
        Err(ConfigError::Io(error)) => problem(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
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
    if editor.phone_port == 0 {
        let port = editor.core.config().port();
        return problem(StatusCode::SERVICE_UNAVAILABLE, editor.core.lang.port_in_use(port));
    }
    let pairing = editor.core.start_pairing(editor.phone_port);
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

async fn press(State(editor): State<Editor>, Path(id): Path<String>) -> Response {
    match editor.core.press(&id).await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(message) => problem(StatusCode::UNPROCESSABLE_ENTITY, message),
    }
}

async fn run_with_output(State(editor): State<Editor>, Path(id): Path<String>) -> Response {
    match editor.core.run_with_output(&id).await {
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

async fn presets(State(editor): State<Editor>) -> Json<Vec<BuiltinPreset>> {
    Json(portable::load_presets(editor.core.os.platform()))
}

#[derive(Deserialize)]
struct ExportQuery {
    include_images: Option<bool>,
}

async fn export_profile(
    State(editor): State<Editor>,
    Path(id): Path<String>,
    Query(query): Query<ExportQuery>,
) -> Response {
    let include_images = query.include_images.unwrap_or(true);
    let config = editor.core.config();
    let platform = editor.core.os.platform();
    let root = editor.core.paths.root.clone();
    match blocking(move || portable::export_profile(&config, &id, platform, &root, include_images)).await {
        Ok(Ok(exported)) => Json(exported).into_response(),
        Ok(Err(error)) => problem(StatusCode::NOT_FOUND, error.to_string()),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn share_profile_link(State(editor): State<Editor>, Path(id): Path<String>) -> Response {
    let config = editor.core.config();
    let platform = editor.core.os.platform();
    match blocking(move || portable::create_share_link(&config, &id, platform)).await {
        Ok(Ok(result)) => Json::<ShareLinkResult>(result).into_response(),
        Ok(Err(error)) => problem(StatusCode::NOT_FOUND, error.to_string()),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn save_file(State(editor): State<Editor>, Json(request): Json<SaveFileRequest>) -> Response {
    let Some(save_picker) = editor.hooks.save_picker.clone() else {
        return StatusCode::NOT_IMPLEMENTED.into_response();
    };
    let clean_name: String = request
        .filename
        .chars()
        .filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control())
        .collect();
    let filename = if clean_name.trim().is_empty() { "openstreamdeck.json".into() } else { clean_name };
    let ext: String = request.extension.chars().filter(|c| c.is_ascii_alphanumeric()).take(16).collect();
    let extension = if ext.is_empty() { "json".into() } else { ext };
    let Ok(Some(path)) = save_picker(filename, extension).await else {
        return Json(SaveFileOutcome { saved: false }).into_response();
    };
    let bytes = request.content.into_bytes();
    match blocking(move || write_atomically(std::path::Path::new(&path), &bytes)).await {
        Ok(Ok(())) => Json(SaveFileOutcome { saved: true }).into_response(),
        Ok(Err(error)) => problem(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn parse_import(State(editor): State<Editor>, body: Bytes) -> Response {
    let platform = editor.core.os.platform();
    let core = editor.core.clone();
    match blocking(move || portable::parse_import_bytes(&body, platform)).await {
        Ok(Ok(parsed)) => Json::<ImportPreview>(core.stage_import(parsed)).into_response(),
        Ok(Err(error)) => problem(StatusCode::UNPROCESSABLE_ENTITY, error.to_string()),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn parse_import_text(State(editor): State<Editor>, Json(request): Json<ImportTextRequest>) -> Response {
    let platform = editor.core.os.platform();
    let use_ko = matches!(editor.core.lang, Lang::Ko);
    let core = editor.core.clone();
    match blocking(move || portable::parse_import_text(&request.text, platform, use_ko)).await {
        Ok(Ok(parsed)) => Json::<ImportPreview>(core.stage_import(parsed)).into_response(),
        Ok(Err(error)) => problem(StatusCode::UNPROCESSABLE_ENTITY, error.to_string()),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn pending_imports(State(editor): State<Editor>) -> Json<Vec<ImportPreview>> {
    Json(editor.core.drain_pending_imports())
}

#[derive(Deserialize)]
struct StagedImageQuery {
    key: String,
}

async fn staged_import_image(
    State(editor): State<Editor>,
    Path(id): Path<String>,
    Query(query): Query<StagedImageQuery>,
) -> Response {
    match editor.core.staged_import_image(&id, &query.key) {
        Some(bytes) => {
            ([(header::CONTENT_TYPE, "image/png"), (header::CACHE_CONTROL, "no-store")], bytes).into_response()
        }
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn commit_import(State(editor): State<Editor>, Path(id): Path<String>) -> Response {
    let core = editor.core.clone();
    match blocking(move || core.commit_import_images(&id)).await {
        Ok(Ok(images)) => Json(CommitImportOutcome { images }).into_response(),
        Ok(Err(error)) => problem(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
        Err(error) => problem(StatusCode::INTERNAL_SERVER_ERROR, error),
    }
}

async fn discard_import(State(editor): State<Editor>, Path(id): Path<String>) -> StatusCode {
    editor.core.discard_import(&id);
    StatusCode::NO_CONTENT
}

fn problem(status: StatusCode, error: String) -> Response {
    (status, Json(Problem { error })).into_response()
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tokio::task::spawn_blocking(work).await.map_err(|error| format!("worker failed: {error}"))
}
