// Turns frames into pictures or into video.
// node film/render.mjs <en|ko> <bodies> <out folder> <scale> frames 0,60,120        stills
// node film/render.mjs <en|ko> <bodies> <out file>   <scale> video [first] [last]   a silent master
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright-core";
import { FPS, FRAMES } from "./timeline.mjs";

const [locale, bodies, out, scale, mode, a, z] = process.argv.slice(2);
const types = { html: "text/html", mjs: "text/javascript", json: "application/json", png: "image/png", jpg: "image/jpeg" };
const here = new URL(".", import.meta.url).pathname;
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://x").pathname;
  const file = path === "/" ? `${here}index.html` : path === "/icons.json" ? `${here}../../desktop/assets/phosphor-fill.json` : path.startsWith("/body/") ? `${bodies}/${path.slice(6)}` : /^\/(shot|make)-/.test(path) ? `out${path}` : here + path;
  response.setHeader("content-type", types[file.split(".").pop()] ?? "text/plain");
  if (existsSync(file)) response.end(readFileSync(file)); else { response.statusCode = 404; response.end(); }
}).listen(0);
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--force-color-profile=srgb"] });
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => console.log("ERROR", e.message));
  await page.goto(`http://localhost:${server.address().port}/?l=${locale}`);
  await page.waitForFunction(() => window.draw);
  const session = await page.context().newCDPSession(page);
  return async (frame, format = "png") => {
    await page.evaluate((f) => window.draw(f), frame);
    const { data } = await session.send("Page.captureScreenshot", { format, optimizeForSpeed: true, clip: { x: 0, y: 0, width: 1920, height: 1080, scale: +scale }, ...(format === "jpeg" && { quality: 92 }) });
    return Buffer.from(data, "base64");
  };
};
const failed = [];
if (mode === "frames") {
  mkdirSync(out, { recursive: true });
  const list = a.split(",").map(Number), next = list.values();
  await Promise.all(Array.from({ length: Math.min(6, list.length) }, async () => { const shoot = await open(); for (const f of next) try { writeFileSync(`${out}/${locale}-${String(f).padStart(4, "0")}.jpg`, await shoot(f, "jpeg")); } catch (e) { failed.push(`${f}: ${e.message.split("\n")[0]}`); } }));
} else {
  const first = +(a ?? 0), last = +(z ?? FRAMES - 1), ready = new Map();
  const ffmpeg = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "png", "-r", `${FPS}`, "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv422p10le", "-c:v", "prores_ks", "-profile:v", "3", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", out], { stdio: ["pipe", "inherit", "inherit"] });
  let take = first, give = first;
  await Promise.all(Array.from({ length: 7 }, async () => {
    const shoot = await open();
    while (take <= last) {
      const f = take++;
      while (f - give > 24) await new Promise((r) => setTimeout(r, 20));
      ready.set(f, await shoot(f));
      while (ready.has(give)) { const picture = ready.get(give); ready.delete(give++); if (!ffmpeg.stdin.write(picture)) await new Promise((r) => ffmpeg.stdin.once("drain", r)); }
    }
  }));
  ffmpeg.stdin.end();
  await new Promise((r) => ffmpeg.on("close", r));
}
await browser.close(); server.close();
if (failed.length) { console.log(failed.slice(0, 5).join("\n"), failed.length, "failed"); process.exit(1); }
