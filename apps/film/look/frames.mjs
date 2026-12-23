// Puts the type, the windows and the color around the rendered phones: one still for each scene.
// node look/frames.mjs <phones> <out> [frame ...]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { C } from "./shots.mjs";
import { cap, css, deck, icon } from "./lib.mjs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const [phones, out, ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const phone = (name, l) => `<img class="phone" src="/${name}-${l}.png">`;
const title = (lines, style = "", more = "") => `<h1 class="voice" style="${style}">${lines.map((x) => `<span>${x}</span>`).join("")}${more}</h1>`;
const win = (name, body, style) => `<div class="win" style="${style}"><div class="bar"><i></i><i></i><i></i><span>${name}</span></div>${body}</div>`;
const big = (k, l, side, style = "", down) => `<div style="position:absolute;width:${side}px;height:${side}px;--side:${side}px;${style}">${cap(k, l, down)}</div>`;
const T = (l, en, ko) => (l === "ko" ? ko : en);

const rows = ["x...x...x...x...", "....x.......x...", "..x...x...x...xx", "x..x..x.x..x.x..", "x.....x........."];
const beat = `<div style="padding:54px 50px"><b class="voice" style="font-size:78px;display:block">Fifteen Keys</b><div style="display:grid;grid-template-columns:repeat(16,1fr);gap:9px;margin-top:44px">${rows.flatMap((r) => [...r].map((s, i) => `<i style="aspect-ratio:1/1.3;border-radius:26%;${i === 6 ? "scale:1.14;" : ""}background:${s === "x" ? (i === 6 ? C.brand : C.purple) : i === 6 ? "#b9b9c2" : i % 8 > 3 ? "#d3d3d9" : "#e4e4e8"}"></i>`)).join("")}</div></div>`;
const code = (l) => `<pre style="font:500 34px/1.85 'SF Mono',Menlo,monospace;padding:36px 44px">press(key) {
  const action = key.action;
<b style="display:block;background:#d9f2e0;margin:0 -44px;padding:0 44px;font-weight:500">  if (!action) return;</b>  haptics.tap();
  return run(action);
}

test("plays", () => press(play));</pre><div style="position:absolute;inset:auto 0 0;background:${C.green};color:#fff;padding:20px 44px;font-size:26px">${T(l, "All tests passed", "테스트를 모두 통과했습니다")}</div>`;
const call = (l) => `<div style="position:absolute;inset:60px 0 0;background:#1a1a1c;padding:14px;display:grid;grid-template:1fr 1fr/1fr 1fr;gap:12px">${[["J", C.teal], ["S", C.orange], ["K", C.pink], [T(l, "You", "나"), C.brand]].map(([n, c], i) => `<div class="voice" style="background:${c};border-radius:16px;display:grid;place-items:center;font-size:88px;color:#fff;position:relative">${n}${i === 3 ? `<span style="position:absolute;right:16px;top:16px;width:62px;height:62px;padding:11px;border-radius:16px;background:#fff;color:#141414">${icon("microphone")}</span>` : ""}</div>`).join("")}</div>`;
const front = (l, name, label, body) => phone(name, l) + title(T(l, ["The deck follows", "the app in front."], ["앞에 온 앱을", "덱이 따라갑니다."]), `left:96px;top:70px;font-size:${l === "ko" ? 92 : 76}px`) + `<div class="behind" style="right:160px;top:206px"></div><div class="behind two" style="right:120px;top:238px"></div>` + win(label, body, "right:80px;top:270px;width:930px;height:690px");

const FRAMES = {
  play: [C.black, (l) => phone("play", l)],
  hero: [C.brand, (l) => phone("hero", l) + title(T(l, ["Your phone,", "now with buttons."], ["내 폰에", "버튼이 생겼다."]), `left:0;right:0;top:${l === "ko" ? 92 : 104}px;text-align:center;font-size:${l === "ko" ? 168 : 146}px`)],
  reply: [C.pink, (l) => phone("reply", l) + title(T(l, ["On my way,", "five minutes."], ["가는 중,", "5분만요."]), "left:0;right:0;top:110px;text-align:center;font-size:190px", '<i class="caret"></i>')],
  deploy: [C.red, (l) => phone("deploy", l) + win(T(l, "Terminal", "터미널"), `<pre style="font:600 46px/1.75 'SF Mono','Apple SD Gothic Neo',monospace;padding:44px 52px">$ ./deploy.sh\n${T(l, "Building… done\nUploading… done\nLive.", "빌드 중… 완료\n올리는 중… 완료\n배포 완료.")}</pre>`, "right:110px;top:150px;width:800px;height:500px;background:#141416;color:#fff")],
  shot: [C.mustard, (l) => phone("shot", l) + win(T(l, "Notes", "메모"), `<p style="font-size:44px;line-height:1.6;padding:40px 50px;white-space:pre-line">${T(l, "Keys I still need\n\nMute everyone\nOrder lunch\nLook busy", "아직 못 만든 키\n\n모두 음소거\n점심 주문\n바쁜 척하기")}</p>`, "left:110px;top:110px;width:640px;height:580px") + `<div class="thumb" style="left:560px;top:560px"><img src="/out/reply-${l}.jpg"></div>`],
  undo: [C.ink, (l) => [[C.mustard, 1180], [C.red, 900], [C.pink, 640], [C.brand, 400]].map(([c, r]) => `<i class="ring" style="background:${c};width:${2 * r}px;height:${2 * r}px;left:${800 - r}px;top:${385 - r}px"></i>`).join("") + phone("undo", l)],
  music: [C.purple, (l) => front(l, "music", T(l, "Music", "음악"), beat)],
  code: [C.purple, (l) => front(l, "code", "deck.ts", code(l))],
  call: [C.purple, (l) => front(l, "call", T(l, "Weekly sync", "주간 회의"), call(l))],
  grid: [C.teal, (l) => phone("grid", l) + title(["8 × 8"], "left:96px;top:130px;font-size:250px;letter-spacing:-.05em") + title(T(l, ["Four big keys", "or sixty-four", "small ones."], ["큰 키 네 개부터", "작은 키", "예순네 개까지."]), "left:104px;top:560px;font-size:92px")],
  make: [C.orange, (l) => phone("make", l) + title(T(l, ["Make it yours."], ["직접 만드세요."]), "left:96px;top:70px;font-size:120px") + win("OpenStreamDeck", `<div class="form"><label>${T(l, "Name", "이름")}<b>${T(l, "Coffee", "커피")}</b></label><label>${T(l, "Color", "색상")}<span>${[C.red, C.orange, C.mustard, C.green, C.teal, C.blue, C.purple, C.pink].map((c) => `<i style="background:${c};${c === C.orange ? "outline:5px solid #141414;outline-offset:4px" : ""}"></i>`).join("")}</span></label><label>${T(l, "Icon", "아이콘")}<span class="ic">${["coffee", "heart", "music-note", "star", "rocket-launch", "camera", "robot", "gift", "bell", "globe", "lock", "bug", "house", "flag", "leaf", "trophy"].map((n, i) => `<em class="${i ? "" : "on"}">${icon(n)}</em>`).join("")}</span></label></div>`, "right:110px;top:250px;width:760px;height:690px")],
  mute: [C.black, (l) => title(T(l, ["It talks to your computer.", "Nobody else."], ["내 컴퓨터하고만", "통신합니다."]), `left:0;right:0;top:${l === "ko" ? 300 : 330}px;text-align:center;font-size:${l === "ko" ? 156 : 124}px;font-stretch:88%`) + big({ name: "mute", icon: "speaker-slash" }, l, 170, "left:875px;top:800px", true)],
  drop: [C.black, (l) => `<div class="wall">${deck("wall", l, 350)}</div>`],
  get: [C.green, (l) => title(T(l, ["Free.", "Get both halves."], ["무료입니다.", "양쪽에 하나씩."]), "left:0;right:0;top:130px;text-align:center;font-size:168px") + `<div class="halves">${[["iPhone", "device-mobile", C.ink], ["iPad", "app-window", C.ink], ["Android", "android-logo", C.ink], 0, ["Mac", "apple-logo", C.brand], ["Windows", "windows-logo", C.brand]].map((k) => (k ? `<div style="--side:230px;width:230px;height:230px">${cap({ name: "x", text: k[0], icon: k[1], color: k[2] }, l)}</div>` : "<b></b>")).join("")}</div>`],
  end: [C.black, (l) => big({ name: "play", icon: "play-pause", color: C.brand }, l, 380, "left:770px;top:170px") + title(T(l, ["Go on, press it."], ["이제 눌러 보세요."]), "left:0;right:0;top:640px;text-align:center;font-size:104px") + `<p style="position:absolute;left:0;right:0;top:810px;text-align:center;font-size:44px">openstreamdeck.com</p>`],
  tall: [C.pink, (l) => phone("tall", l) + title(T(l, ["On my way,", "five minutes."], ["가는 중,", "5분만요."]), "left:0;right:0;top:210px;text-align:center;font-size:150px", '<i class="caret"></i>')],
};
const extra = `
em svg,.win span svg{display:block;width:100%;height:100%}
.phone{position:absolute;inset:0;width:100%;height:100%}
h1{position:absolute}h1 span{display:block;white-space:nowrap}
.caret{position:absolute;width:12px;height:.8em;background:#fff;bottom:.12em;margin-left:16px}h1 span:last-of-type{display:inline-block}
.ring{position:absolute;border-radius:50%}
.behind{position:absolute;width:850px;height:300px;border-radius:22px;background:#8a8a90}.behind.two{width:890px;background:#c4c4ca}
.thumb{position:absolute;width:520px;border:10px solid #fff;border-radius:22px;overflow:hidden;box-shadow:0 40px 80px -20px rgb(0 0 0/.6)}.thumb img{display:block;width:100%}
.wall{position:absolute;left:50%;top:50%;translate:-50% -50%}
.halves{position:absolute;left:0;right:0;top:640px;display:flex;justify-content:center;gap:24px}.halves b{width:70px}
.form{padding:44px 50px;display:grid;gap:34px;font-size:25px}.form label{display:grid;gap:14px}.form b{font-size:36px;background:#ececee;border-radius:16px;padding:14px 24px}
.form span{display:flex;gap:16px;flex-wrap:wrap}.form span i{width:62px;height:62px;border-radius:24%}.form em{width:64px;height:64px;padding:12px;border-radius:16px}.form .ic{gap:17px}.form em.on{background:#141414;color:#fff}`;

// A small server, because a page made from a string may not load files.
const server = createServer((request, response) => {
  const url = decodeURIComponent(request.url.slice(1));
  const [name, l] = url.split("?")[0].split(".")[0].split("-");
  if (url.startsWith("frame/")) {
    const [, f, locale] = url.split("/");
    response.setHeader("content-type", "text/html; charset=utf-8");
    return response.end(`<!DOCTYPE html><meta charset="utf-8"><style>${css}${extra}</style><body style="background:${FRAMES[f][0]};${f === "tall" ? "width:1080px;height:1920px" : ""}">${FRAMES[f][1](locale)}`);
  }
  try { response.end(readFileSync(url.startsWith("out/") ? resolve(out, url.slice(4)) : resolve(phones, `${name}-${l}.png`))); } catch { response.statusCode = 404; response.end(); }
}).listen(0);
const { port } = server.address();
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const shoot = async (l) => {
  for (const f of Object.keys(FRAMES)) {
    if (only.length && !only.includes(f)) continue;
    const tab = await browser.newPage({ viewport: f === "tall" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 } });
    tab.on("response", (r) => r.status() >= 400 && !r.url().includes("favicon") && console.log("missing", r.url()));
    await tab.goto(`http://localhost:${port}/frame/${f}/${l}`, { waitUntil: "networkidle" });
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: `${out}/${f}-${l}.jpg`, quality: 90 });
    await tab.close();
  }
};
await Promise.all(["en", "ko"].map(shoot));
await browser.close(); server.close();
