// Downloads Gasoek One (SIL Open Font License) with only the characters the Korean headings use.
// Run `pnpm font` after changing a Korean heading. A test fails when a character is missing.
import { writeFile } from "node:fs/promises";
import { TEXT } from "../src/text.ts";
import { hangul, voice } from "../src/voice.ts";

const text = hangul(voice(TEXT.ko));
const query = new URLSearchParams({ family: "Gasoek One", text });
// The service picks the file format from the browser's name.
const css = await fetch(`https://fonts.googleapis.com/css2?${query}`, { headers: { "user-agent": "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36" } });
const url = (await css.text()).match(/url\((https:[^)]+)\) format\('woff2'\)/)?.[1];
if (!url) throw new Error("Google Fonts did not return a WOFF2 file");
const font = new Uint8Array(await (await fetch(url)).arrayBuffer());
await writeFile(new URL("../src/fonts/gasoek-one-ko.woff2", import.meta.url), font);
await writeFile(new URL("../src/fonts/gasoek-one-ko.txt", import.meta.url), `${text}\n`);
console.log(`${text.length} characters, ${Math.round(font.length / 1024)} KB`);
