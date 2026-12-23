// Draws one frame of the film from its time alone, so any frame can be made on its own and in any order.
import { C, FLOOD, FRONT, GRID, MAKE, PRESSES, SCENES, UNDO, at, beatOf, camera, filmTime, inOut, onScreen, out, phoneShot, seconds, span, spring } from "./timeline.mjs";

const icons = await (await fetch("/icons.json")).json();
const icon = (name) => { if (!icons[name]) throw new Error(`No icon ${name}`); return `<svg viewBox="0 0 256 256" fill="currentColor">${icons[name]}</svg>`; };
const locale = new URLSearchParams(location.search).get("l") ?? "en";
const T = (en, ko) => (locale === "ko" ? ko : en);
const ko = locale === "ko";
const W = 1920, H = 1080;

/* Decks */
const key = (name, icon, color, more) => ({ name, icon, color, ...more });
const play = key(T("Play", "재생"), "play-pause", C.brand), mute = key(T("Mute", "음소거"), "speaker-slash"), next = key(T("Next", "다음"), "skip-forward"), previous = key(T("Previous", "이전"), "skip-back");
const home = [
  key(T("Reply", "답장"), "chat-circle-text", C.pink), key(T("Undo", "실행 취소"), "arrow-u-up-left"), key(T("Screenshot", "스크린샷"), "camera"), key(T("Notes", "메모"), "note-pencil", C.mustard), key(T("Colors", "색상"), "", "", { nest: [C.red, C.orange, C.mustard, C.green] }),
  key(T("Deploy", "배포"), "rocket-launch", C.red), previous, play, next, mute,
  key(T("Zoom in", "확대"), "magnifying-glass-plus"), key(T("Zoom out", "축소"), "magnifying-glass-minus"), key(T("Lights", "조명"), "lightbulb"), key(T("Close", "닫기"), "x-square"), key(T("Download", "다운로드"), "download-simple", C.green),
];
const way = key(T("On my way", "가는 중"), "chat-text");
const FRONTS = {
  music: [previous, play, next, key(T("Quieter", "작게"), "speaker-low"), mute, key(T("Louder", "크게"), "speaker-high")],
  code: [key(T("Comment", "주석"), "text-align-left"), key(T("New test", "새 테스트"), "magic-wand", C.purple), key(T("Run tests", "테스트"), "check-circle", C.green), key(T("Commit", "커밋"), "git-commit", C.blue), play, mute],
  call: [key(T("Mic", "마이크"), "microphone", C.brand), key(T("Camera", "카메라"), "video-camera"), key(T("Hand", "손들기"), "hand-palm", C.mustard), key(T("Share", "공유"), "monitor-arrow-up", C.green), way, key(T("Leave", "나가기"), "phone-disconnect", C.red)],
};
const many = "heart star flag sun cloud bell lock globe key leaf gift cube rocket-launch bug robot trophy camera scissors wrench hammer anchor compass umbrella calendar envelope bookmark alarm calculator image link pencil printer trash tag car database eye user house lightning moon shuffle folder coffee".split(" ");
const hues = [C.brand, "", C.pink, "", C.mustard, "", "", C.red, "", C.green, C.purple, "", C.orange];
const small = Array.from({ length: 64 }, (_, i) => key("", many[i % many.length], hues[(i * 5 + (i >> 3)) % hues.length]));
const coffee = (b) => key(b > 53 ? T("Coffee", "커피").slice(0, Math.ceil(span(b, 53, 1) * T(6, 2))) : "", b >= MAKE.pick + 0.08 ? "coffee" : "", b >= MAKE.color + 0.08 ? C.orange : "", { empty: b < 53 });
const maker = (b) => [key(T("Screenshot", "스크린샷"), "camera", C.blue), key(T("Notes", "메모"), "note-pencil", C.mustard), { ...way, color: C.pink }, coffee(b), key(T("Deploy", "배포"), "rocket-launch", C.red), key(T("Play", "재생"), "play-pause", C.purple)];
const wall = home.map((k, i) => ({ ...k, color: k.color || [0, C.teal, C.purple, 0, C.ink, 0, C.orange, 0, C.teal, C.purple, C.mustard, C.pink, C.orange, C.red][i] }));

/** The deck a scene shows, how it is laid out, and when it was dealt. */
function deckOf(scene, b) {
  if (scene.name === "front") { const [since, app] = at(FRONT, b); return { id: app, cols: 3, rows: 2, keys: FRONTS[app], since, app }; }
  if (scene.name === "grid") { const [since, cols, rows] = at(GRID, b); return { id: "grid", cols, rows, keys: small.slice(0, cols * rows), since }; }
  if (scene.name === "make") return { id: "make", cols: 3, rows: 2, keys: maker(b), since: 52 };
  return { id: "home", cols: 5, rows: 3, keys: home, since: -9 };
}

/* Keys */
/** How far down a key is: 60 ms down, a short hold, then the spring. */
const pressed = (b, id, index) => {
  let down = 0;
  for (const [when, deck, i] of PRESSES) {
    if (deck !== id || i !== index) continue;
    const s = seconds(b - when) + 0.06; // it lands on the beat
    if (s > 0 && s < 1.2) down = Math.max(down, s < 0.06 ? out(s / 0.06) : s < 0.15 ? 1 : 1 - spring(s - 0.15));
  }
  return down;
};
function cap(k, side, { down = 0, alpha = 1, scale = 1, status, dim = 0 } = {}) {
  const art = status === "running" ? `<i class="run" style="rotate:${k.turn}turn"></i>` : status === "ok" ? '<i class="ok"></i>' : k.nest ? `<i class="nest">${k.nest.map((c) => `<i style="background:${c}"></i>`).join("")}</i>` : k.icon ? icon(k.icon) : "";
  return `<span class="cap ${k.name || k.wordless ? "" : "bare"}" style="width:${side}px;height:${side}px;font-size:${side}px;opacity:${alpha};scale:${scale * (1 - 0.08 * down)};${k.color ? `--key:${k.color};` : k.empty ? "--key:#0d0d0e;" : ""}filter:brightness(${1 + 0.3 * Math.max(0, down) - dim})"><span class="art">${art}</span><span class="title">${k.name}</span></span>`;
}

/* The phone: the drawn keys laid on the rendered glass by the same camera. */
const FIT = (body, cols, rows) => {
  const w = body.w - 2 * body.rim, h = body.h - 2 * body.rim;
  return Math.min((w * 0.93) / (cols * 1.1 - 0.1), (h * 0.9) / (rows * 1.1 - 0.1));
};
const place = (body, cols, rows, i) => { const s = FIT(body, cols, rows), g = s * 1.1; return { s, x: ((i % cols) - (cols - 1) / 2) * g, y: (Math.floor(i / cols) - (rows - 1) / 2) * g }; };
function lens(c) {
  const up = (c.up * Math.PI) / 180, side = (c.side * Math.PI) / 180;
  const dir = [Math.sin(side) * Math.cos(up), -Math.cos(side) * Math.cos(up), Math.sin(up)];
  const eye = [c.x + dir[0] * c.far, c.y + dir[1] * c.far, dir[2] * c.far];
  const f = dir.map((v) => -v), n = Math.hypot(f[0], f[1]), r = [f[1] / n, -f[0] / n, 0];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const F = (c.lens / 36) * W, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const to = (v) => { const X = dot(r, v), Y = dot(u, v), D = dot(f, v); return [F * X + (W / 2) * D, -F * Y + (H / 2) * D, D]; };
  return { to, eye };
}
const project = (c, x, y) => { const { to, eye } = lens(c), [X, Y, D] = to([x - eye[0], -y - eye[1], 0.016 - eye[2]]); return [X / D, Y / D]; };
function phone(scene, b) {
  const c = camera(b), shot = phoneShot(scene, b), deck = deckOf(scene, b), { to, eye } = lens(c);
  const K = c.far < 12 ? 420 : 130; // drawn pixels in a centimetre, finer up close
  const a = to([1 / K, 0, 0]), v = to([0, -1 / K, 0]), o = to([-eye[0], -eye[1], 0.016 - eye[2]]), n = o[2];
  const m = [a[0], a[1], 0, a[2], v[0], v[1], 0, v[2], 0, 0, n, 0, o[0], o[1], 0, o[2]].map((x) => (x / n).toFixed(9));
  const lit = scene.name === "play" ? (i) => (i === 7 ? 1 : 0) : b < 6 && scene.at < 2 ? (i) => (i === 7 ? 1 : out(span(b, 2.9 + 0.17 * Math.hypot((i % 5) - 2, Math.floor(i / 5) - 1), 0.7))) : () => 1;
  const keys = deck.keys.map((k, i) => {
    const { s, x, y } = place(c, deck.cols, deck.rows, i), side = s * K, alpha = lit(i);
    if (!alpha) return "";
    const age = seconds(b - deck.since) - 0.012 * (i % deck.cols) - 0.02 * Math.floor(i / deck.cols);
    const deal = deck.since < 0 ? 1 : 0.8 + 0.2 * spring(age + 0.05, 0.34, 0.6);
    let status;
    if (deck.id === "home" && i === 5 && scene.name === "deploy") { if (b > 16.2 && b < 18.9) status = "running"; else if (b >= 18.9) status = "ok"; }
    if (deck.id === "code" && i === 2 && b > 34.7 && b < 40) { status = b < 35.4 ? "running" : "ok"; }
    const wave = scene.name === "grid" && b > 50.6 ? Math.max(0, Math.sin(Math.PI * span(b, 50.6 + 0.07 * ((i % deck.cols) + Math.floor(i / deck.cols)), 0.4))) * 0.7 : 0;
    return `<div style="position:absolute;left:${x * K - side / 2}px;top:${y * K - side / 2}px">${cap({ ...k, turn: seconds(b) * 1.4 }, side, { down: Math.max(pressed(b, deck.id, i), wave), alpha: alpha * (deck.since < 0 ? 1 : span(age, -0.05, 0.06)), scale: deal, status })}</div>`;
  }).join("");
  const layer = (style = "") => `<div class="lens" style="${style}"><div class="glass" style="transform:matrix3d(${m})">${keys}</div></div>`;
  // Up close the lens has a shallow focus: soft towards the far and the near edge.
  const soft = c.far < 12 ? out(span(c.up, 80, -40)) * 13 : 0;
  const drawn = soft > 0.3 ? layer("mask-image:linear-gradient(transparent 22%,#000 42%,#000 60%,transparent 88%)") + layer(`filter:blur(${soft}px);mask-image:linear-gradient(#000 22%,transparent 42%,transparent 60%,#000 88%)`) : layer();
  return `<img class="body" src="/body/${shot.id}.png">${drawn}`;
}

/* Type */
const KICK = (b) => { const s = seconds(((b % 1) + 1) % 1); return Math.max(0, 1 - s / 0.3) ** 2 * Math.min(1, s / 0.03); };
/** Letters that land one by one from `from`, and then keep time with the kick. */
function title(lines, style, b, { from = -9, each = 0.05, beat = 0, gone } = {}) {
  let n = 0;
  return `<h1 class="voice" style="${style}">${lines.map((line) => `<span class="line">${line.split(" ").map((word) => `<span class="word">${[...word].map((letter) => {
    const start = from + each * n++, s = seconds(b - start), p = s <= 0 ? 0 : spring(s, 0.36, 0.62), heard = b - 0.03 * n, k = beat && heard > beat ? KICK(heard) : 0, strong = Math.floor(heard) % 2 === 0;
    const wide = ko ? `scale:${strong ? `${1 + 0.1 * k} ${1 - 0.1 * k}` : `${1 - 0.09 * k} ${1 + 0.07 * k}`}` : `font-stretch:${112 + (strong ? 26 : -30) * k}%`;
    return `<i style="opacity:${s > 0 ? 1 : 0};transform:translateY(${(1 - p) * 0.55}em) scale(${0.7 + 0.3 * p});${wide}">${letter}</i>`;
  }).join("")}</span>`).join(" ")}</span>`).join("")}</h1>`;
}
function typed(lines, style, b, from, each, stop) {
  let left = Math.floor(Math.max(0, b - from) / each), blink = b > stop && Math.floor((b - stop) * 2) % 2 === 1, done = false;
  return `<h1 class="voice" style="${style}">${lines.map((line, i) => { const show = [...line].slice(0, left).join(""), here = !done && (left <= [...line].length || i === lines.length - 1); left = Math.max(0, left - [...line].length); if (here) done = true; return `<span class="line">${show || "&#8203;"}${here ? `<i class="caret" style="opacity:${blink ? 0 : 1}"></i>` : ""}</span>`; }).join("")}</h1>`;
}
const win = (name, body, style, p = 1, from = "80px, 60px", cls = "") => `<div class="win ${cls}" style="${style};opacity:${Math.min(1, p * 2.5)};transform:translate(${from.split(", ").map((v) => `${parseFloat(v) * (1 - p)}px`)}) scale(${0.9 + 0.1 * p})"><div class="bar"><i></i><i></i><i></i><span>${name}</span></div>${body}</div>`;
const pop = (b, when, response = 0.4, damping = 0.68) => spring(seconds(b - when), response, damping);

/* The three apps in front */
const rows = ["x...x...x...x...", "....x.......x...", "..x...x...x...xx", "x..x..x.x..x.x..", "x.....x........."];
const music = (b) => {
  const on = b >= 30, beat = Math.max(0, b - 30), step = Math.floor(b * 4) % 16, loud = b >= 31 ? 0.72 + 0.2 * Math.min(1, pop(b, 31)) : 0.72, now = seconds(beat) + 41, names = T(["Kick", "Clap", "Hat", "Bass", "Keys"], ["킥", "클랩", "하이햇", "베이스", "키"]);
  return `<div class="song"><header><div><b class="voice">Fifteen Keys</b><p>OpenStreamDeck</p></div><div class="lcd"><b>${Math.floor(now / 60)}:${String(Math.floor(now % 60)).padStart(2, "0")}</b><small>112 BPM</small></div></header>
<div class="grid"><span></span>${Array.from({ length: 16 }, (_, i) => `<small class="${i % 4 ? "" : "beat"}">${i % 4 ? "" : i / 4 + 1}</small>`).join("")}${rows.map((r, n) => `<span>${names[n]}</span>${[...r].map((s, i) => { const hot = on && i === step; return `<i style="scale:${hot && s === "x" ? 1.14 : 1};background:${s === "x" ? (hot ? C.brand : C.purple) : hot ? "#b9b9c2" : i % 8 > 3 ? "#d9d9df" : "#e8e8ec"}"></i>`; }).join("")}`).join("")}</div>
<footer>${icon("skip-back")}<span class="play" style="background:${on ? C.brand : "#141414"}">${icon(on ? "pause" : "play")}</span>${icon("skip-forward")}<div class="slider">${icon("speaker-high")}<div><u style="width:${loud * 100}%"></u><i style="left:${loud * 100}%"></i></div></div></footer></div>`; };
const TINT = [[/("[^"]*")/, "#b3261e"], [/\b(const|if|return|import|from)\b/, "#8b3fc0"], [/\b(press|run|tap|test)(?=\()/, "#1c5fd0"], [/\b(key|action|haptics|play)\b/, "#0f6f73"]];
const tint = (text) => { const all = new RegExp(TINT.map(([r]) => r.source).join("|"), "g"); return text.replace(all, (m) => `<span style="color:${TINT.find(([r]) => new RegExp(r.source.replace("(?=\\()", "")).test(m))[1]}">${m}</span>`); };
const code = (b) => {
  const add = 'test("plays", () => press(play));', n = Math.floor(span(b, 33, 0.9) * add.length), status = b < 34.7 ? 0 : b < 35.4 ? 1 : 2;
  const lines = ["press(key) {", "  const action = key.action;", "  if (!action) return;", "  haptics.tap();", "  return run(action);", "}", ""];
  const files = [["folder-open", "src", 0], ["file-ts", "app.ts", 1], ["file-ts", "deck.ts", 1, 1], ["file-ts", "haptics.ts", 1], ["file-ts", "run.ts", 1], ["folder", "test", 0], ["file-ts", "main.ts", 0]];
  return `<div class="ide"><aside>${files.map(([i, name, deep, on]) => `<p class="${on ? "on" : ""}" style="padding-left:${18 + deep * 24}px">${icon(i)}${name}${on && n ? "<u></u>" : ""}</p>`).join("")}</aside><pre>${lines.map((l, i) => `<p><i>${i + 12}</i>${tint(l)}</p>`).join("")}<p class="${n ? "new" : ""}"><i>19</i>${n === add.length ? tint(add) : add.slice(0, n)}${n < add.length ? '<i class="caret thin"></i>' : ""}</p></pre></div>
<div class="strip" style="background:${status === 2 ? C.green : "#ececee"};color:${status === 2 ? "#fff" : "#3a3a40"}">${icon(status === 2 ? "check-circle" : "git-branch")}<b>${[n ? T("main, 1 file changed", "main, 파일 1개 변경") : "main", T("Running tests…", "테스트 실행 중…"), T("All 65 tests passed", "테스트 65개를 모두 통과했습니다")][status]}</b><em>TypeScript</em></div>`; };
/** A person made of a few plain shapes. */
const person = (skin, hair, shirt, look) => `<svg viewBox="-62 -10 324 178" class="who" preserveAspectRatio="xMidYMax slice"><path d="M30 170c0-42 30-54 70-54s70 12 70 54z" fill="${shirt}"/><path d="M84 96h32v26c0 8-7 14-16 14s-16-6-16-14z" fill="${skin}" style="filter:brightness(.88)"/>${look === 1 ? `<path d="M58 70c0-34 18-50 42-50s42 16 42 50v44c-8 6-16 6-20 0H78c-4 6-12 6-20 0z" fill="${hair}"/>` : ""}<rect x="70" y="36" width="60" height="70" rx="29" fill="${skin}"/>${look === 0 ? `<path d="M66 62c-4-30 14-42 36-42s38 12 32 42c-6-14-14-19-34-19s-28 5-34 19z" fill="${hair}"/>` : look === 1 ? `<path d="M69 66c2-22 12-34 31-34s29 12 31 34c-16-3-28-9-36-20-5 11-14 18-26 20z" fill="${hair}"/>` : look === 2 ? `<circle cx="100" cy="20" r="13" fill="${hair}"/><path d="M67 62c0-26 14-34 33-34s33 8 33 34c-8-12-18-16-33-16s-25 4-33 16z" fill="${hair}"/>` : `<path d="M66 66c-6-36 18-46 40-44 20 2 32 16 28 44-4-10-8-14-12-22-16 8-38 6-46 4-4 6-8 10-10 18z" fill="${hair}"/>`}<circle cx="88" cy="72" r="3.600" fill="#1c1c20"/><circle cx="112" cy="72" r="3.600" fill="#1c1c20"/><path d="M91 88q9 7 18 0" fill="none" stroke="#1c1c20" stroke-width="3" stroke-linecap="round"/></svg>`;
const call = (b) => {
  const hand = b >= 37, muted = b >= 38.5, people = [["Jun", C.teal, "#f0c39c", "#2b211c", "#f4efe6", 0], ["Sol", C.orange, "#8d5a3b", "#17120f", "#f2d16b", 1], ["Kai", C.pink, "#e6ad84", "#5b2f1c", "#2c3e66", 2], [T("You", "나"), C.brand, "#f3cfae", "#1d1a1c", "#17181c", 3]];
  const time = 728 + Math.floor(seconds(b - 28)), mic = (off) => `${icon("microphone")}${off ? "<u></u>" : ""}`;
  return `<div class="call">${people.map(([n, c, skin, hair, shirt, look], i) => `<div style="background:${i === 3 && muted ? "#3b3c42" : c};${i === 1 ? `box-shadow:0 0 0 ${4 + 2 * Math.sin(seconds(b) * 9)}px #5fdc86` : ""}">${person(skin, hair, shirt, look)}<small>${i === 3 && muted ? `<q>${mic(true)}</q>` : ""}${n}</small>${i === 3 && hand && b < 42 ? `<span class="badge" style="right:14px;scale:${pop(b, 37)};background:${C.mustard};color:#fff">${icon("hand-palm")}</span>` : ""}</div>`).join("")}</div>
<nav><time>${Math.floor(time / 60)}:${String(time % 60).padStart(2, "0")}</time>${[["microphone", muted, C.red], ["video-camera"], ["hand-palm", hand && b < 42, C.mustard], ["monitor-arrow-up"], ["phone-disconnect", true, C.red]].map(([i, on, c], k) => `<span style="${on ? `background:${c}` : ""}">${k === 0 ? mic(muted) : icon(i)}</span>`).join("")}<time></time></nav>`; };
const APPS = { music: [T("Music", "음악"), music], code: ["deck.ts", code], call: [T("Weekly sync", "주간 회의"), call] };
const DARKS = { call: "dark" };
function front(b) {
  const order = (n) => { const list = ["music", "code", "call"]; for (const [, app] of FRONT.slice(0, n + 1)) { list.splice(list.indexOf(app), 1); list.unshift(app); } return list; };
  const now = FRONT.findLastIndex(([when]) => when <= b), after = order(Math.max(0, now)), before = now > 0 ? order(now - 1) : after, move = now > 0 ? inOut(span(b, FRONT[now][0] - 0.02, 0.5)) : 1, enter = pop(b, 28.7, 0.5, 0.75);
  // The app you switch to lands on top at once, like on a real computer. The others sink back behind it.
  const depth = (app) => before.indexOf(app) + (after.indexOf(app) - before.indexOf(app)) * move;
  return [...after].reverse().map((app) => { const chosen = now > 0 && app === after[0], d = chosen ? 0 : depth(app), come = chosen ? pop(b, FRONT[now][0], 0.28, 0.72) : 1, [name, body] = APPS[app]; return `<div class="win ${d > 0.5 ? "back" : ""} ${DARKS[app] ?? ""}" style="right:80px;top:270px;width:930px;height:690px;opacity:${chosen ? span(b, FRONT[now][0] - 0.04, 0.12) : Math.min(1, enter * 2)};transform:translate(${d * 28 + 140 * (1 - enter)}px,${-d * 38 + 90 * (1 - enter) + 46 * (1 - come)}px) scale(${(1 - 0.055 * d) * (0.92 + 0.08 * enter) * (0.94 + 0.06 * come)});filter:brightness(${1 - 0.17 * d})"><div class="bar"><i></i><i></i><i></i><span>${name}</span></div>${body(b)}</div>`; }).join("")
    + title(T(["The deck follows", "the app in front."], ["앞에 온 앱을", "덱이 따라갑니다."]), `left:96px;top:70px;font-size:${ko ? 92 : 76}px`, b, { from: 28.8, each: 0.045 });
}

/* Making a key: the pictures are the real editor, one after each step (editor/shoot.mjs). */
const edit = await (await fetch(`/make-${locale}/steps.json`)).json();
const EDITOR = { left: 680, top: 200, zoom: 1180 / 860 };
function make(b) {
  const letters = edit.steps.filter((s) => s.startsWith("name-")).length - 1;
  const step = b < MAKE.name ? "start" : b < MAKE.color ? `name-${Math.ceil(span(b, MAKE.name, 1) * letters)}` : b < MAKE.open ? "color" : b < MAKE.pick ? "open" : b < MAKE.done ? "pick" : "done";
  const spot = (name) => [EDITOR.left + edit.hits[name][0] * EDITOR.zoom, EDITOR.top + edit.hits[name][1] * EDITOR.zoom];
  const stops = [[MAKE.name - 0.6, 1500, 1000], ...["name", "color", "open", "pick"].flatMap((n) => [[MAKE[n] - 0.02, ...spot(n)], [MAKE[n] + (n === "name" ? 0.9 : 0.12), ...spot(n)]]), [MAKE.done + 0.5, 1180, 1130]];
  const i = Math.max(0, Math.min(stops.length - 2, stops.findLastIndex(([when]) => when <= b)));
  const [t0, x0, y0] = stops[i], [t1, x1, y1] = stops[i + 1], p = inOut(span(b, t0, t1 - t0)), tap = Math.max(...["name", "color", "open", "pick"].map((n) => Math.max(0, 1 - Math.abs(seconds(b - MAKE[n])) / 0.09)));
  const come = pop(b, 52.55, 0.5, 0.75);
  return title(T(["Make it yours."], ["직접 만드세요."]), `left:96px;top:52px;font-size:${ko ? 118 : 104}px`, b, { from: 52.4, each: 0.05 })
    + `<div class="win editor" style="left:${EDITOR.left}px;top:${EDITOR.top}px;width:1180px;height:${560 * EDITOR.zoom}px;opacity:${Math.min(1, come * 2.5)};transform:translate(${140 * (1 - come)}px,${90 * (1 - come)}px) scale(${0.9 + 0.1 * come})"><img src="/make-${locale}/${step}.png"><div class="lights"><i></i><i></i><i></i></div></div>`
    + (b < MAKE.done + 0.5 ? `<svg class="cursor" style="left:${x0 + (x1 - x0) * p}px;top:${y0 + (y1 - y0) * p}px;scale:${1 - 0.18 * tap}" viewBox="0 0 24 24"><path d="M4 2l15 12.500-6.700.900 3.900 7.200-3 1.500-3.800-7.300L4 21.500z" fill="#141414" stroke="#fff" stroke-width="1.600" stroke-linejoin="round"/></svg>` : "")
    + (b > 57.6 ? `<div class="toast" style="transform:translateX(${(1 - pop(b, 57.7)) * 660}px)"><span style="background:${C.orange}">${icon("coffee")}</span><div><b>${T("Coffee ordered", "커피를 주문했습니다")}</b><br>${T("Ready in five minutes", "5분 뒤에 준비됩니다")}</div><time>${T("now", "지금")}</time></div>` : "");
}

/* What each scene puts around the phone */
const CENTER = "left:0;right:0;text-align:center;";
const hero = T(["Your phone,", "now with buttons."], ["내 폰에", "버튼이 생겼다."]);
const OVER = {
  play: () => "",
  hero: (b) => (b < 4 ? "" : title(hero, `${CENTER}top:${ko ? 92 : 104}px;font-size:${ko ? 168 : 146}px`, b, { from: 4, each: ko ? 0.13 : 0.06, beat: 6 })),
  reply: (b) => typed(T(["On my way,", "five minutes."], ["가는 중,", "5분만요."]), `${CENTER}top:110px;font-size:190px`, b, 12.5, T(0.105, 0.24), 15),
  deploy: (b) => {
    const bar = (from, len) => { const n = Math.round(span(b, from, len) * 22); return `<s>${"█".repeat(n)}</s><u>${"█".repeat(22 - n)}</u> ${String(Math.round(span(b, from, len) * 100)).padStart(3)}%`; };
    const ok = '<b class="g">✓</b>', line = (when, html) => (b >= when ? `<p>${html}</p>` : "");
    return win(`<b>openstreamdeck</b>&ensp;zsh`, `<div class="shell"><p><b class="c">~/openstreamdeck</b> <b class="m">main</b></p><p><b class="g">❯</b> ./deploy.sh${b < 16.7 ? '<i class="caret thin"></i>' : ""}</p>`
      + (b >= 16.9 && b < 17.6 ? `<p>${T("Building", "빌드 중")}  ${bar(16.9, 0.65)}</p>` : line(17.6, `${ok} ${T("Built", "빌드 완료")} <em>${T("218 files, 1.9 s", "파일 218개, 1.9초")}</em>`)) + line(17.65, `${ok} ${T("Tests passed", "테스트 통과")} <em>64/64</em>`)
      + (b >= 17.8 && b < 18.7 ? `<p>${T("Uploading", "올리는 중")} ${bar(17.8, 0.85)}</p>` : line(18.7, `${ok} ${T("Uploaded", "업로드 완료")} <em>${T("4.2 MB, 0.8 s", "4.2MB, 0.8초")}</em>`))
      + (b >= 18.9 ? `<p class="live">${T("Live", "배포 완료")} <em>${T("in 3.4 seconds", "3.4초 걸림")}</em></p>` : "") + `</div>`, "right:100px;top:120px;width:880px;height:540px;background:#16171b;color:#e9e9ee", pop(b, 16.35), "160px, -40px", "dark"); },
  shot: (b) => { const text = T("Keys I still need\n\nMute everyone\nOrder lunch\nLook busy", "아직 못 만든 키\n\n모두 음소거\n점심 주문\n바쁜 척하기"), n = Math.floor(span(b, 20.6, 1.7) * text.length), p = pop(b, 22.12, 0.36, 0.62);
    const [head, , ...tasks] = text.slice(0, n).split("\n"), caret = b < 23.6 ? '<i class="caret thin"></i>' : "", all = text.split("\n").slice(2);
    return win(T("Notes", "메모"), `<div class="note"><time>${T("Today, 9:41", "오늘 오전 9:41")}</time><h2>${head}${n <= head.length ? caret : ""}</h2>${tasks.map((line, i) => `<p><i></i>${line}${i === tasks.length - 1 ? caret : ""}</p>`).join("")}</div>`, "left:110px;top:110px;width:680px;height:560px", pop(b, 20.35), "-160px, -40px") + (b > 22.1 ? `<div class="thumb" style="transform:scale(${2.4 - 1.4 * p}) rotate(${-3 * p}deg);opacity:${span(b, 22.1, 0.12)}"><img src="/shot-${locale}.jpg"></div>` : "") + `<i class="flash" style="opacity:${b >= 22 ? Math.max(0, 1 - seconds(b - 22) / 0.3) : 0}"></i>`; },
  front,
  grid: (b) => { const [since, c, r] = at(GRID, b), p = pop(b, since, 0.3, 0.55); return `<h1 class="voice" style="left:96px;top:140px;font-size:232px;letter-spacing:-.05em;transform-origin:0 60%;transform:scale(${0.88 + 0.12 * p})">${c} × ${r}</h1>` + title(T(["Four big keys", "or sixty-four", "small ones."], ["큰 키 네 개부터", "작은 키", "예순네 개까지."]), `left:104px;top:560px;font-size:${ko ? 88 : 70}px`, b, { from: 44.7, each: T(0.1, 0.2) }); },
  make,
  mute: (b) => { const s = 170; return title(T(["It talks to your computer."], ["내 컴퓨터하고만"]), `${CENTER}top:${ko ? 300 : 340}px;font-size:${ko ? 156 : 100}px;`, b, { from: 60.9, each: 0 }) + title(T(["Nobody else."], ["통신합니다."]), `${CENTER}top:${ko ? 462 : 444}px;font-size:${ko ? 156 : 100}px`, b, { from: ko ? 61.6 : 62.9, each: 0 }) + `<div style="position:absolute;left:875px;top:790px">${cap(mute, s, { down: pressed(b, "mute", 0) })}</div>`; },
  wall: (b) => { const side = 350, zoom = 1 + 1.7 * (1 - out(span(b, 68, 1.3))), n = Math.floor((b - 68) * 4), order = [7, 3, 11, 5, 9, 1, 13, 0, 8, 10, 4, 6, 12, 2, 5, 14];
    return `<div style="position:absolute;inset:0;scale:${zoom}">${wall.map((k, i) => { let d = 0; for (let j = Math.max(0, n - 4); j <= n; j++) { if (order[j] !== i && order[(j + 7) % 16] !== i) continue; const s = seconds(b - 68 - j / 4) + 0.02; d = Math.max(d, s < 0.05 ? out(s / 0.05) : 1 - spring(s - 0.05)); } return `<div style="position:absolute;left:${W / 2 + ((i % 5) - 2.5) * side * 1.1 + side * 0.05}px;top:${H / 2 + (Math.floor(i / 5) - 1.5) * side * 1.1 + side * 0.05}px">${cap(k, side, { down: d * 1.4, dim: 0.28 * (1 - Math.max(0, d)) })}</div>`; }).join("")}</div>`; },
  get: (b) => { const list = [["iPhone", "device-mobile", C.ink], ["iPad", "device-tablet", C.ink], ["Android", "device-mobile-camera", C.ink], 0, ["Mac", "laptop", C.brand], ["Windows", "desktop-tower", C.brand]]; let n = 0;
    return title(T(["Free, open source.", "Get both halves."], ["무료 오픈소스입니다.", "양쪽에 하나씩."]), `${CENTER}top:130px;font-size:${ko ? 150 : 146}px`, b, { from: 72.2, each: ko ? 0.07 : 0.045, beat: 74 }) + `<div class="halves">${list.map((k) => { if (!k) return "<b></b>"; const i = n++, p = pop(b, 73 + i * 0.25, 0.36, 0.58); return `<div style="transform:translateY(${(1 - p) * -260}px);opacity:${span(b, 73 + i * 0.25, 0.1)}">${cap(key(k[0], k[1], k[2]), 230, { down: pressed(b, "get", i) })}</div>`; }).join("")}</div>`; },
  // The key that was there all along turns out to be the middle of the app's icon.
  end: (b) => { const side = 150, g = side * 1.19, breathe = b > 81 ? 0.03 * Math.sin((b - 81) * Math.PI) ** 2 : 0;
    return Array.from({ length: 9 }, (_, i) => { const mid = i === 4, p = mid ? pop(b, 76.7, 0.4, 0.6) : pop(b, 77.6 + 0.1 * [0, 1, 2, 7, 0, 3, 6, 5, 4][i], 0.4, 0.7); if (p <= 0) return ""; return `<div style="position:absolute;left:${W / 2 + ((i % 3) - 1.5) * g + (g - side) / 2}px;top:${360 + (Math.floor(i / 3) - 1.5) * g}px">${cap({ name: "", icon: mid ? "play-pause" : "", color: mid ? C.brand : "#2b2b2e" }, side, { scale: (0.6 + 0.4 * p) * (mid ? 1 + breathe : 1), alpha: Math.min(1, p * 2) })}</div>`; }).join("")
      + title(["OpenStreamDeck"], `${CENTER}top:690px;font-size:104px`, b, { from: 78.4, each: 0.05 })
      + `<p class="url" style="opacity:${span(b, 80, 0.3)}">${T("Go on, press it.", "이제 눌러 보세요.")}<br><b>openstreamdeck.com</b></p>`; },
};

/** Where a scene's color starts: the key whose press began it. */
function origin(scene) {
  const press = PRESSES.find(([when]) => when === scene.at);
  if (scene.name === "get") return [W / 2 + 2 * 385, H / 2 + 385];
  if (scene.name === "end") return [1261, 755];
  if (!press) return [W / 2, H / 2];
  const before = SCENES[SCENES.indexOf(scene) - 1], d = deckOf(before, scene.at - 0.01), c = camera(scene.at), { x, y } = place(c, d.cols, d.rows, press[2]);
  return project(c, x, y);
}

const root = document.querySelector("#film");
export async function draw(frame) {
  const real = beatOf(frame), b = filmTime(real), scenes = onScreen(b);
  root.innerHTML = scenes.map((scene, i) => {
    let clip = "";
    if (i > 0) { const [x, y] = origin(scene), reach = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([p, q]) => Math.hypot(p - x, q - y))), p = span(b, scene.at, FLOOD); clip = `clip-path:circle(${reach * (1 - (1 - p) ** 3)}px at ${x}px ${y}px);`; }
    return `<section style="background:${scene.ground};${clip}">${scene.phone ? phone(scene, b) : ""}${OVER[scene.name](b)}</section>`;
  }).join("") + (real >= UNDO.from && real < UNDO.to ? `<div class="back">${icon("arrow-u-up-left")}</div>` : "");
  await document.fonts.ready;
  await Promise.all([...root.querySelectorAll("img")].map((image) => image.decode().catch(() => { throw new Error(`${image.src} is missing`); })));
}
// The Korean font arrives in slices, one for each group of letters, so ask for every letter the film may show.
const letters = await (await fetch("/film.mjs")).text();
await Promise.all(["800 100px Anybody", "400 100px 'Gasoek One'"].map((f) => document.fonts.load(f, letters)));
window.draw = draw;
