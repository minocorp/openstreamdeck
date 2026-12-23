import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { COLOR, BRAND, INK } from "../src/colors.ts";
import { FILLER } from "../src/filler.ts";
import { ICONS } from "../src/icon-names.ts";
import { upright } from "../src/layout.ts";
import { TEXT } from "../src/text.ts";
import { hangul, voice } from "../src/voice.ts";
import { newest } from "../worker/releases.ts";

test("the Korean font file has every character of the Korean headings", () => {
  const drawn = readFileSync(new URL("../src/fonts/gasoek-one-ko.txt", import.meta.url), "utf8");
  expect([...hangul(voice(TEXT.ko))].filter((letter) => !drawn.includes(letter)), "run `pnpm font`").toEqual([]);
});

test("white text is readable on every page colour", () => {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  for (const hex of [...Object.values(COLOR), BRAND, INK]) expect(1.05 / (light(hex) + 0.05), hex).toBeGreaterThanOrEqual(4.5);
});

test("the largest grid has a named key with an icon in every place", () => {
  expect(FILLER).toHaveLength(64);
  for (const [icon, en, ko] of FILLER) {
    expect(ICONS).toContain(icon);
    expect(en && ko).toBeTruthy();
  }
});

describe("the deck on a phone", () => {
  test("turns to the shape of the screen and keeps its order", () => {
    expect(upright({ columns: 5, rows: 3 }, 390, 844)).toMatchObject({ columns: 3, rows: 5 });
    expect(upright({ columns: 5, rows: 3 }, 844, 390)).toMatchObject({ columns: 5, rows: 3 });
    expect(upright({ columns: 2, rows: 6 }, 844, 390)).toMatchObject({ columns: 6, rows: 2 });
    expect(upright({ columns: 2, rows: 2 }, 390, 844).order).toEqual([0, 1, 2, 3]);
  });
});

describe("downloads", () => {
  const feed = ["android-v0.3.0", "ios-v0.3.0", "v0.4.0", "v0.3.0"].map((tag) => `<id>tag:github.com,2008:Repository/1/${tag}</id>`).join("");
  const at = "https://github.com/minocorp/openstreamdeck/releases/download";
  test.each([
    ["mac", `${at}/v0.4.0/OpenStreamDeck-0.4.0.dmg`],
    ["windows", `${at}/v0.4.0/OpenStreamDeck-0.4.0-x64-setup.exe`],
    ["windows-arm", `${at}/v0.4.0/OpenStreamDeck-0.4.0-arm64-setup.exe`],
    ["android", `${at}/android-v0.3.0/OpenStreamDeck-0.3.0.apk`],
  ])("%s gets its newest file", (name, url) => expect(newest(feed, name)).toBe(url));
  test("an empty feed gives nothing", () => expect(newest("", "mac")).toBeNull());
});
