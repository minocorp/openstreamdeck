import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { COLOR, BRAND, INK } from "../src/colors.ts";
import { FILLER } from "../src/filler.ts";
import { ICONS } from "../src/icon-names.ts";
import { upright } from "../src/layout.ts";
import { decodeWireDeck, encodeWireDeck, presetToWireDeck, wireDeckToPortableJson, type PresetFile } from "../src/share.ts";
import { TEXT } from "../src/text.ts";
import { hangul, voice } from "../src/voice.ts";
import { renderDeckOgPng } from "../worker/og.ts";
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

describe("shared presets and wire format", () => {
  test("every repo preset encodes, decodes, exports portable json, and renders an OG PNG", () => {
    const slugs = JSON.parse(readFileSync(new URL("../../../presets/index.json", import.meta.url), "utf8")) as string[];
    const allIcons = JSON.parse(readFileSync(new URL("../../desktop/assets/phosphor-fill.json", import.meta.url), "utf8")) as Record<string, string>;
    expect(slugs.length).toBeGreaterThanOrEqual(7);
    for (const slug of slugs) {
      const preset = JSON.parse(readFileSync(new URL(`../../../presets/${slug}.json`, import.meta.url), "utf8")) as PresetFile;
      expect(preset.slug).toBe(slug);
      expect(preset.grid.columns).toBeGreaterThanOrEqual(preset.grid.rows);
      for (const key of preset.keys) {
        if (key.icon) expect(Object.hasOwn(allIcons, key.icon), `${slug}:${key.icon}`).toBe(true);
      }
      const wire = presetToWireDeck(preset, "en", "macos");
      const encoded = encodeWireDeck(wire);
      const decoded = decodeWireDeck(encoded);
      expect(decoded?.n).toBe(wire.n);
      expect(decoded?.g).toEqual(wire.g);
      const portable = JSON.parse(wireDeckToPortableJson(decoded!)) as { format: string; version: number };
      expect(portable.format).toBe("openstreamdeck.profile");
      expect(portable.version).toBe(1);
    }
    const first = JSON.parse(readFileSync(new URL(`../../../presets/${slugs[0]}.json`, import.meta.url), "utf8")) as PresetFile;
    const png = renderDeckOgPng(presetToWireDeck(first, "en", "macos"));
    expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  test("rejects malformed share payloads", () => {
    expect(decodeWireDeck("")).toBeNull();
    expect(decodeWireDeck("!!!not-base64!!!")).toBeNull();
  });
});
