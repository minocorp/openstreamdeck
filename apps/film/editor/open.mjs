// Opens the real desktop editor in a browser page, with sample keys in place of the desktop app.
import { readFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";

const here = new URL(".", import.meta.url).pathname;
const types = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", woff2: "font/woff2" };
const icon = (name) => ({ type: "builtin", name });

export function config(ko) {
  const T = (en, korean) => (ko ? korean : en);
  const key = (slot, en, korean, name, background_color, action) => ({ id: `k${slot}`, slot, title: T(en, korean), icon: icon(name), background_color, action });
  const page = (buttons) => [{ buttons }];
  return {
    version: 1,
    grid: { columns: 3, rows: 2 },
    default_profile_id: "main",
    profiles: [
      { id: "main", name: T("Mac", "매일"), pages: page([
        key(0, "Screenshot", "스크린샷", "camera", "#2E75CB", { type: "hotkey", keys: "cmd+shift+4" }),
        key(1, "Notes", "메모", "note-pencil", "#956F03", { type: "open", target: "/System/Applications/Notes.app" }),
        key(2, "On my way", "가는 중", "chat-teardrop-text", "#B95087", { type: "text", text: T("On my way, five minutes.", "가는 중, 5분만요.") }),
        { id: "new", slot: 3, title: "", action: { type: "shell", command: "./coffee.sh" } },
        key(4, "Deploy", "배포", "rocket-launch", "#C35047", { type: "shell", command: "./deploy.sh" }),
        key(5, "Play", "재생", "play-pause", "#8861C4", { type: "media", key: "play_pause" }),
      ]) },
      { id: "music", name: T("Music", "음악"), auto_switch: { apps: ["/System/Applications/Music.app"] }, pages: page([]) },
      { id: "code", name: T("Code", "코드"), auto_switch: { apps: ["/Applications/Code.app"] }, pages: page([]) },
      { id: "call", name: T("Weekly sync", "주간 회의"), auto_switch: { apps: ["/Applications/Call.app"] }, pages: page([]) },
    ],
  };
}

/** Serves the built editor and answers it like the desktop app does. */
export function serve(built, locale) {
  const state = { config: config(locale === "ko"), previews: {}, desktop_name: "Mac", platform: "macos", active_profile_id: "main", can_post_events: true, opens_at_login: true, native_window: true, available_update: null, revision: 0 };
  const icons = JSON.parse(readFileSync(`${here}../../desktop/assets/phosphor-fill.json`));
  // The desktop app draws each key's icon and hands it out as an image.
  const answer = () => ({ ...state, previews: Object.fromEntries(state.config.profiles.flatMap((p) => p.pages).flatMap((p) => p.buttons).filter((k) => k.icon?.type === "builtin").map((k) => [k.id, { title: k.title, icon: k.icon, image: { id: k.icon.name, covers: false } }])) });
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    const send = (body) => { response.setHeader("content-type", "application/json"); response.end(JSON.stringify(body)); };
    if (path === "/api/state") return send(answer());
    if (path === "/api/config") { let body = ""; for await (const part of request) body += part; state.config = JSON.parse(body); state.revision += 1; return send(answer()); }
    if (path === "/api/icons") return send(icons);
    if (path.startsWith("/api/images/")) { const art = icons[path.slice(12)]; response.setHeader("content-type", "image/svg+xml"); return response.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="#fff">${art}</svg>`); }
    if (path === "/api/devices" || path.startsWith("/api/apps") || path === "/api/shortcuts") return send([]);
    if (path === "/api/events") return response.writeHead(200, { "content-type": "text/event-stream" }).write(":\n\n");
    if (path.startsWith("/api/")) return response.writeHead(path === "/api/mirror" ? 204 : 404).end();
    const file = `${built}${path === "/" ? "/index.html" : path}`;
    if (!existsSync(file)) return response.writeHead(404).end();
    response.setHeader("content-type", types[file.split(".").pop()] ?? "application/octet-stream");
    response.end(readFileSync(file));
  });
  return new Promise((ready) => server.listen(0, () => ready({ server, url: `http://localhost:${server.address().port}/#key=film&native=1` })));
}
