use std::{collections::BTreeMap, net::Ipv4Addr, sync::Arc};

use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderValue, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
};
use qrcode::{QrCode, render::svg};
use rust_embed::RustEmbed;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::sync::oneshot;
use ts_rs::TS;

use crate::{
    app::{self, ConfigError, Core, DeviceInfo},
    config::Config,
    icons, images,
    os::{InstalledApp, Pick, RunningApp},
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
    picker: Option<Picker>,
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
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct EditorState {
    pub config: Arc<Config>,
    pub previews: BTreeMap<String, String>,
    pub desktop_name: String,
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

pub async fn start(core: Arc<Core>, phone_port: u16, picker: Option<Picker>) -> std::io::Result<Running> {
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let port = listener.local_addr()?.port();
    let key = hex::encode(rand::random::<[u8; 32]>());
    let editor = Editor {
        core,
        key_hash: Sha256::digest(&key).into(),
        host: format!("127.0.0.1:{port}").into(),
        phone_port,
        picker,
    };
    let app = router(editor);
    tokio::spawn(async move { axum::serve(listener, app).await });
    Ok(Running { port, key })
}

fn router(editor: Editor) -> Router {
    let api = Router::new()
        .route("/state", get(state))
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

fn editor_state(editor: &Editor, config: Arc<Config>) -> EditorState {
    EditorState { previews: editor.core.previews(&config), config, desktop_name: editor.core.desktop_name.clone() }
}

async fn state(State(editor): State<Editor>) -> Json<EditorState> {
    let config = editor.core.config();
    Json(blocking(move || editor_state(&editor, config)).await)
}

async fn update_config(State(editor): State<Editor>, Json(config): Json<Config>) -> Response {
    blocking(move || match editor.core.update_config(config) {
        Ok(config) => Json(editor_state(&editor, config)).into_response(),
        Err(ConfigError::Invalid(invalid)) => problem(StatusCode::UNPROCESSABLE_ENTITY, invalid.to_string()),
        Err(ConfigError::Io(error)) => problem(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    })
    .await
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
    blocking(move || match app::store_image(&editor.core.paths.root, &body) {
        Ok((path, opaque)) => Json(Uploaded { path, opaque }).into_response(),
        Err(error) => problem(StatusCode::UNPROCESSABLE_ENTITY, error.to_string()),
    })
    .await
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
    let Some(picker) = editor.picker else {
        return StatusCode::NOT_IMPLEMENTED.into_response();
    };
    Json(Picked { path: picker(request.kind).await.ok().flatten() }).into_response()
}

async fn running_apps(State(editor): State<Editor>) -> Json<Vec<RunningApp>> {
    Json(blocking(move || editor.core.os.running_apps()).await)
}

async fn installed_apps(State(editor): State<Editor>) -> Json<Vec<InstalledApp>> {
    Json(blocking(move || editor.core.os.installed_apps()).await)
}

#[derive(Deserialize)]
struct IconQuery {
    path: String,
    size: Option<u32>,
}

async fn app_icon(State(editor): State<Editor>, Query(query): Query<IconQuery>) -> Response {
    let size = query.size.unwrap_or(64).clamp(16, 256);
    let png = blocking(move || {
        let path = std::path::Path::new(&query.path);
        let image = if path.is_absolute() && path.exists() { editor.core.os.app_icon(path, size) } else { None };
        image.map(|image| images::encode(&image))
    })
    .await;
    match png {
        Some(png) => ([(header::CONTENT_TYPE, "image/png"), (header::CACHE_CONTROL, "private, max-age=3600")], png)
            .into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn press(State(editor): State<Editor>, Path(id): Path<String>) -> Response {
    match editor.core.press(&id).await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(message) => problem(StatusCode::UNPROCESSABLE_ENTITY, message),
    }
}

async fn shortcuts(State(editor): State<Editor>) -> Json<Vec<String>> {
    Json(blocking(move || editor.core.os.shortcuts()).await)
}

fn problem(status: StatusCode, error: String) -> Response {
    (status, Json(Problem { error })).into_response()
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> T {
    tokio::task::spawn_blocking(work).await.expect("editor work does not panic")
}
