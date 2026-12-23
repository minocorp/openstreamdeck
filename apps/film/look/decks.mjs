// Draws what the phone shows, for Blender to put on the glass.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { DECKS } from "./shots.mjs";
import { deck, page } from "./lib.mjs";
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME });
for (const locale of ["en", "ko"]) for (const [name, d] of Object.entries(DECKS)) {
  const [w, h] = d.tablet ? [2400, 1800] : d.tall ? [1200, 2600] : [2600, 1200];
  const side = Math.floor(Math.min((w * 0.93) / (d.cols * 1.1 - 0.1), (h * 0.9) / (d.rows * 1.1 - 0.1)));
  const tab = await browser.newPage({ viewport: { width: w, height: h } });
  await tab.setContent(page(`<main style="width:${w}px;height:${h}px;background:#000;display:grid;place-items:center">${deck(name, locale, name === "one" ? 700 : side)}</main>`, "body{width:auto;height:auto}"));
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: `${out}/${name}-${locale}.png` });
  await tab.close();
}
await browser.close();
