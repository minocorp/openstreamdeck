// Makes a key in the real editor and takes a picture after every step.
// node editor/shoot.mjs <en|ko> <built editor> <out folder>
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { serve } from "./open.mjs";

const [locale, built, out] = process.argv.slice(2), ko = locale === "ko";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const { server, url } = await serve(built, locale);
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const page = await browser.newPage({ viewport: { width: 860, height: 560 }, deviceScaleFactor: 3, locale: ko ? "ko-KR" : "en-US", colorScheme: "light", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15" });
page.setDefaultTimeout(3000);
page.on("pageerror", (e) => { throw e; });
await page.goto(url);
const steps = [], hits = {};
const shoot = async (name) => { await page.waitForTimeout(350); await page.screenshot({ path: `${out}/${name}.png`, caret: "initial" }); steps.push(name); };
/** Clicks like a person, and notes where, so that the film can move its pointer there. */
const click = async (name, target) => { const box = await target.boundingBox(); hits[name] = [box.x + box.width / 2, box.y + box.height / 2]; await target.click(); await page.mouse.move(300, 552); };

const key = page.locator("main").getByRole("button", { name: /coffee\.sh/ }).first();
await key.waitFor();
await page.keyboard.press("Meta+b");
await key.click();
await page.mouse.move(300, 552);
await shoot("start");
const name = page.locator("aside").getByRole("textbox", { name: ko ? "이름" : "Name", exact: true });
await click("name", name);
await shoot("name-0");
const word = [...(ko ? "커피" : "Coffee")];
for (const [i] of word.entries()) { await name.fill(word.slice(0, i + 1).join("")); await shoot(`name-${i + 1}`); }
await click("color", page.locator("aside").getByRole("radio", { name: ko ? "주황" : "Orange" }));
await shoot("color");
await click("open", page.locator("aside button").filter({ hasText: ko ? "없음" : "No Image" }).last());
await shoot("open");
// The editor suggests a cup by itself, from the key's name and command.
await click("pick", page.getByRole("button", { name: "coffee", exact: true }).first());
await shoot("pick");
await page.keyboard.press("Escape");
await shoot("done");
writeFileSync(`${out}/steps.json`, JSON.stringify({ steps, hits }));
await browser.close();
server.close();
process.exit(0);
