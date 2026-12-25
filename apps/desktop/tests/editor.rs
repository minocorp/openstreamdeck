mod common;

use openstreamdeck::net::editor::{self, KEY_HEADER};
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

#[tokio::test]
async fn supports_run_output_live_mirror_and_settings() {
    let editor = Editor::start().await;

    let state = editor.json(reqwest::Method::GET, "/api/state").await;
    assert_eq!(state["active_profile_id"], "p_default");
    assert_eq!(state["can_post_events"], true);
    assert_eq!(state["opens_at_login"], false);
    assert_eq!(state["native_window"], false);

    // /api/run/{id} returns JSON RunOutcome
    let run = editor.json(reqwest::Method::POST, "/api/run/b_capture").await;
    assert!(run.get("output").is_some());
    let run_fail = editor.request(reqwest::Method::POST, "/api/run/b_exit").send().await.unwrap();
    assert_eq!(run_fail.status(), StatusCode::UNPROCESSABLE_ENTITY);

    // /api/mirror switches active_profile_id until cleared
    let mirrored = editor
        .request(reqwest::Method::PUT, "/api/mirror")
        .json(&json!({ "profile_id": "p_figma" }))
        .send()
        .await
        .unwrap();
    assert_eq!(mirrored.status(), StatusCode::NO_CONTENT);
    assert_eq!(editor.json(reqwest::Method::GET, "/api/state").await["active_profile_id"], "p_figma");

    let cleared =
        editor.request(reqwest::Method::PUT, "/api/mirror").json(&json!({ "profile_id": null })).send().await.unwrap();
    assert_eq!(cleared.status(), StatusCode::NO_CONTENT);
    assert_eq!(editor.json(reqwest::Method::GET, "/api/state").await["active_profile_id"], "p_default");

    // /api/settings returns current settings state cleanly even without host hooks
    let settings = editor
        .request(reqwest::Method::PUT, "/api/settings")
        .json(&json!({ "opens_at_login": true }))
        .send()
        .await
        .unwrap();
    assert_eq!(settings.status(), StatusCode::OK);
    assert_eq!(settings.json::<Value>().await.unwrap()["opens_at_login"], false);

    // /api/events streams live SSE events when profile mirror changes
    let mut sse = editor.request(reqwest::Method::GET, "/api/events").send().await.unwrap();
    assert_eq!(sse.status(), StatusCode::OK);
    assert!(sse.headers()[header::CONTENT_TYPE].to_str().unwrap().contains("text/event-stream"));

    let trigger = editor
        .request(reqwest::Method::PUT, "/api/mirror")
        .json(&json!({ "profile_id": "p_figma" }))
        .send()
        .await
        .unwrap();
    assert_eq!(trigger.status(), StatusCode::NO_CONTENT);

    let chunk = tokio::time::timeout(std::time::Duration::from_secs(3), sse.chunk())
        .await
        .expect("sse event arrived")
        .unwrap()
        .unwrap();
    let payload = std::str::from_utf8(&chunk).unwrap();
    assert!(payload.contains("active_profile_changed") && payload.contains("p_figma"), "unexpected sse: {payload}");
}

#[tokio::test]
async fn supports_host_hooks_update_events_and_rejects_pairing_when_phone_port_zero() {
    use std::sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    };
    use tokio::sync::oneshot;
    use tokio_util::sync::CancellationToken;

    let directory = tempfile::tempdir().unwrap();
    let (core, _) = common::core(directory.path());
    let login = Arc::new(AtomicBool::new(false));
    let perm_calls = Arc::new(AtomicUsize::new(0));
    let update_calls = Arc::new(AtomicUsize::new(0));
    let shutdown = CancellationToken::new();

    let save_path = directory.path().join("exported.osdprofile");
    let hooks = editor::HostHooks {
        picker: Some(Arc::new(|kind| {
            let (tx, rx) = oneshot::channel();
            let _ = tx.send(Some(format!("/picked/{kind:?}")));
            rx
        })),
        save_picker: Some({
            let save_path = save_path.clone();
            Arc::new(move |_name, _ext| {
                let (tx, rx) = oneshot::channel();
                let _ = tx.send(Some(save_path.to_string_lossy().into_owned()));
                rx
            })
        }),
        opens_at_login: Some({
            let login = login.clone();
            Arc::new(move || login.load(Ordering::SeqCst))
        }),
        set_opens_at_login: Some({
            let login = login.clone();
            Arc::new(move |enabled| {
                login.store(enabled, Ordering::SeqCst);
                Ok(())
            })
        }),
        request_permission: Some({
            let perm_calls = perm_calls.clone();
            Arc::new(move || {
                perm_calls.fetch_add(1, Ordering::SeqCst);
            })
        }),
        check_for_updates: Some({
            let update_calls = update_calls.clone();
            Arc::new(move || {
                update_calls.fetch_add(1, Ordering::SeqCst);
            })
        }),
        native_window: true,
    };

    // phone_port = 0 simulates bind failure (AddrInUse).
    let running = editor::start_with_hooks(core.clone(), 0, hooks, shutdown.clone()).await.unwrap();
    let client = Client::new();
    let base = format!("http://127.0.0.1:{}", running.port);
    let req = |method: reqwest::Method, path: &str| {
        client.request(method, format!("{base}{path}")).header(KEY_HEADER, &running.key)
    };

    // Pairing returns 503 instead of broken port=0 QR.
    assert_eq!(
        req(reqwest::Method::POST, "/api/pairing").send().await.unwrap().status(),
        StatusCode::SERVICE_UNAVAILABLE
    );

    // Picker, settings, permission, and update hooks work.
    let picked: Value = req(reqwest::Method::POST, "/api/pick")
        .json(&json!({ "kind": "folder" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(picked["path"], "/picked/Folder");

    // Save-file hook writes atomically to the picked path.
    let saved: Value = req(reqwest::Method::POST, "/api/save-file")
        .json(&json!({ "filename": "deck.osdprofile", "extension": "osdprofile", "content": "{\"ok\":true}\n" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(saved["saved"], true);
    assert_eq!(std::fs::read_to_string(&save_path).unwrap(), "{\"ok\":true}\n");

    // Bundled presets, profile export, share link, and import parsing all work end-to-end.
    let presets: Value = req(reqwest::Method::GET, "/api/presets").send().await.unwrap().json().await.unwrap();
    assert!(presets.as_array().unwrap().len() >= 7);

    let profile_id = core.config().default_profile_id.clone();
    let exported: Value = req(reqwest::Method::GET, &format!("/api/profiles/{profile_id}/export"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(exported["format"], "openstreamdeck.profile");

    let shared: Value = req(reqwest::Method::POST, &format!("/api/profiles/{profile_id}/share-link"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let share_url = shared["url"].as_str().unwrap();
    assert!(share_url.starts_with("https://openstreamdeck.com/p?d="));

    let preview: Value = req(reqwest::Method::POST, "/api/imports/from-text")
        .json(&json!({ "text": share_url }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(preview["kind"], "profile");

    let settings: Value = req(reqwest::Method::PUT, "/api/settings")
        .json(&json!({ "opens_at_login": true }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(settings["opens_at_login"], true);

    assert_eq!(req(reqwest::Method::POST, "/api/permission").send().await.unwrap().status(), StatusCode::NO_CONTENT);
    assert_eq!(perm_calls.load(Ordering::SeqCst), 1);

    assert_eq!(req(reqwest::Method::POST, "/api/update").send().await.unwrap().status(), StatusCode::NO_CONTENT);
    assert_eq!(update_calls.load(Ordering::SeqCst), 1);

    // available_update appears in state and broadcasts over SSE.
    let mut sse = req(reqwest::Method::GET, "/api/events").send().await.unwrap();
    core.set_available_update(Some("0.4.0".into()));
    let chunk = tokio::time::timeout(std::time::Duration::from_secs(3), sse.chunk())
        .await
        .expect("update sse arrived")
        .unwrap()
        .unwrap();
    let payload = std::str::from_utf8(&chunk).unwrap();
    assert!(payload.contains("update_available") && payload.contains("0.4.0"), "unexpected sse: {payload}");
    let state: Value = req(reqwest::Method::GET, "/api/state").send().await.unwrap().json().await.unwrap();
    assert_eq!(state["available_update"], "0.4.0");
    assert_eq!(state["native_window"], true);

    shutdown.cancel();
}
