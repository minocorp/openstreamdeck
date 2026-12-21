mod common;

use openstreamdeck::editor::{self, KEY_HEADER};
use reqwest::{Client, StatusCode, header};
use serde_json::{Value, json};

struct Editor {
    client: Client,
    base: String,
    key: String,
    directory: tempfile::TempDir,
}

impl Editor {
    async fn start() -> Editor {
        let directory = tempfile::tempdir().unwrap();
        let (core, _) = common::core(directory.path());
        let running = editor::start(core, 33250, None).await.unwrap();
        assert!(running.url(Some("devices")).ends_with(&format!("/#key={}&screen=devices", running.key)));
        Editor {
            client: Client::new(),
            base: format!("http://127.0.0.1:{}", running.port),
            key: running.key,
            directory,
        }
    }

    fn request(&self, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        self.client.request(method, format!("{}{path}", self.base)).header(KEY_HEADER, &self.key)
    }

    async fn json(&self, method: reqwest::Method, path: &str) -> Value {
        let response = self.request(method, path).send().await.unwrap();
        assert_eq!(response.status(), StatusCode::OK, "{path}");
        response.json().await.unwrap()
    }
}

#[tokio::test]
async fn requires_the_key_and_the_exact_host() {
    let editor = Editor::start().await;
    let url = format!("{}/api/state", editor.base);
    assert_eq!(editor.client.get(&url).send().await.unwrap().status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        editor.client.get(&url).header(KEY_HEADER, "wrong").send().await.unwrap().status(),
        StatusCode::UNAUTHORIZED
    );
    let rebinding = editor
        .client
        .get(&url)
        .header(KEY_HEADER, &editor.key)
        .header(header::HOST, "attacker.example")
        .send()
        .await
        .unwrap();
    assert_eq!(rebinding.status(), StatusCode::MISDIRECTED_REQUEST);

    let response = editor.request(reqwest::Method::GET, "/api/state").send().await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert!(response.headers()["content-security-policy"].to_str().unwrap().contains("frame-ancestors 'none'"));
    assert!(response.headers().get("access-control-allow-origin").is_none());
}

#[tokio::test]
async fn reads_and_writes_the_config_with_previews() {
    let editor = Editor::start().await;
    let state = editor.json(reqwest::Method::GET, "/api/state").await;
    assert_eq!(state["desktop_name"], "Test Mac");
    assert_eq!(state["config"]["profiles"][0]["id"], "p_default");
    let image_id = state["previews"]["b_capture"]["id"].as_str().unwrap().to_owned();
    assert_eq!(state["previews"]["b_capture"]["covers"], false);
    assert!(state["previews"]["b_play"]["id"].is_string());
    assert!(state["previews"].get("b_exit").is_none());

    let png = editor.client.get(format!("{}/api/images/{image_id}", editor.base)).send().await.unwrap();
    assert_eq!(png.status(), StatusCode::OK);
    assert_eq!(png.headers()[header::CONTENT_TYPE], "image/png");

    let mut config = state["config"].clone();
    config["profiles"][0]["pages"][0]["buttons"][0]["background_color"] = json!("#FFCC00");
    let saved = editor.request(reqwest::Method::PUT, "/api/config").json(&config).send().await.unwrap();
    assert_eq!(saved.status(), StatusCode::OK);
    let saved: Value = saved.json().await.unwrap();
    assert_ne!(saved["previews"]["b_capture"]["id"], json!(image_id));
    let on_disk: Value =
        serde_json::from_slice(&std::fs::read(editor.directory.path().join("config.json")).unwrap()).unwrap();
    assert_eq!(on_disk["profiles"][0]["pages"][0]["buttons"][0]["background_color"], "#FFCC00");

    config["profiles"][1]["pages"][0]["buttons"][0]["id"] = json!("b_capture");
    let invalid = editor.request(reqwest::Method::PUT, "/api/config").json(&config).send().await.unwrap();
    assert_eq!(invalid.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(invalid.json::<Value>().await.unwrap()["error"], "id b_capture is used more than once");
}

#[tokio::test]
async fn serves_icons_apps_shortcuts_and_pairing() {
    let editor = Editor::start().await;
    let icons = editor.json(reqwest::Method::GET, "/api/icons").await;
    assert_eq!(icons.as_object().unwrap().len(), 1512);
    assert_eq!(
        editor.json(reqwest::Method::GET, "/api/apps").await,
        json!([{ "bundle_id": "com.figma.Desktop", "name": "Figma" }])
    );
    assert_eq!(editor.json(reqwest::Method::GET, "/api/shortcuts").await, json!(["Morning"]));
    assert_eq!(
        editor.json(reqwest::Method::GET, "/api/apps/installed").await,
        json!([{ "name": "Figma", "path": "/Applications/Figma.app", "bundle_id": "com.figma.Desktop" }])
    );
    let icon = editor
        .request(reqwest::Method::GET, "/api/app-icon?path=/Applications/Figma.app&size=999")
        .send()
        .await
        .unwrap();
    assert_eq!(icon.status(), StatusCode::NOT_FOUND);

    assert_eq!(
        editor.request(reqwest::Method::POST, "/api/press/b_capture").send().await.unwrap().status(),
        StatusCode::NO_CONTENT
    );
    let failed = editor.request(reqwest::Method::POST, "/api/press/b_exit").send().await.unwrap();
    assert_eq!(failed.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert!(failed.json::<Value>().await.unwrap()["error"].is_string());

    let pairing = editor.json(reqwest::Method::POST, "/api/pairing").await;
    let url = pairing["url"].as_str().unwrap();
    assert!(url.starts_with("openstreamdeck://pair?id="));
    assert!(url.contains("&port=33250&fp="));
    assert!(pairing["svg"].as_str().unwrap().contains("<svg"));
    assert!(pairing["expires_at"].as_u64().unwrap() > 0);
    assert_eq!(
        editor.request(reqwest::Method::DELETE, "/api/pairing").send().await.unwrap().status(),
        StatusCode::NO_CONTENT
    );

    assert_eq!(editor.json(reqwest::Method::GET, "/api/devices").await, json!([]));
    assert_eq!(
        editor.request(reqwest::Method::DELETE, "/api/devices/nope").send().await.unwrap().status(),
        StatusCode::NOT_FOUND
    );
    let pick =
        editor.request(reqwest::Method::POST, "/api/pick").json(&json!({ "kind": "target" })).send().await.unwrap();
    assert_eq!(pick.status(), StatusCode::NOT_IMPLEMENTED);
}

#[tokio::test]
async fn stores_uploaded_pictures_as_png_and_shows_covering_ones_as_jpeg() {
    let editor = Editor::start().await;
    let mut jpeg = Vec::new();
    image::RgbImage::from_pixel(1600, 800, image::Rgb([10, 200, 30]))
        .write_to(&mut std::io::Cursor::new(&mut jpeg), image::ImageFormat::Jpeg)
        .unwrap();
    let uploaded = editor.request(reqwest::Method::POST, "/api/images").body(jpeg).send().await.unwrap();
    assert_eq!(uploaded.status(), StatusCode::OK);
    let uploaded: Value = uploaded.json().await.unwrap();
    assert_eq!(uploaded["opaque"], true);
    let path = uploaded["path"].as_str().unwrap().to_owned();
    assert!(path.starts_with("images/") && path.ends_with(".png"));
    let stored = image::open(editor.directory.path().join(&path)).unwrap();
    assert_eq!((stored.width(), stored.height()), (1024, 512));

    let mut config = editor.json(reqwest::Method::GET, "/api/state").await["config"].clone();
    config["profiles"][0]["pages"][0]["buttons"][2]["icon"] = json!({ "type": "image", "path": path, "fill": true });
    let saved = editor.request(reqwest::Method::PUT, "/api/config").json(&config).send().await.unwrap();
    let image_id = saved.json::<Value>().await.unwrap()["previews"]["b_exit"]["id"].as_str().unwrap().to_owned();
    let preview = editor.client.get(format!("{}/api/images/{image_id}", editor.base)).send().await.unwrap();
    assert_eq!(preview.headers()[header::CONTENT_TYPE], "image/jpeg");

    let garbage = editor.request(reqwest::Method::POST, "/api/images").body("nope").send().await.unwrap();
    assert_eq!(garbage.status(), StatusCode::UNPROCESSABLE_ENTITY);
}
