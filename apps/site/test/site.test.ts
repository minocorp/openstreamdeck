import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";
import { COLOR, BRAND, INK } from "../src/colors.ts";
import { FILLER } from "../src/filler.ts";
import { ICONS } from "../src/icon-names.ts";
import { upright } from "../src/layout.ts";
import { TEXT } from "../src/text.ts";
import { hangul, voice } from "../src/voice.ts";
import { download } from "../worker/download.ts";
import { REFS } from "../worker/releases.ts";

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
  afterEach(() => vi.unstubAllGlobals());
  const page = "https://github.com/minocorp/openstreamdeck/releases";
  const refs = (...tags: string[]) => tags.map((tag) => `003f0123456789012345678901234567890123456789 refs/tags/${tag}\n`).join("");

  /** GitHub with these tags, where only the files in `released` exist. */
  async function get(name: string, tags: string[], released: string[], missing = 404) {
    vi.stubGlobal("fetch", async (url: string) => (url === REFS ? new Response(refs(...tags)) : new Response(null, { status: released.some((file) => url.endsWith(file)) ? 302 : missing })));
    const response = await download(name);
    return response.headers.get("location")?.replace(`${page}/download/`, "") ?? response.status;
  }

  test.each([
    ["mac", "v0.10.0/OpenStreamDeck-0.10.0.dmg"],
    ["windows", "v0.10.0/OpenStreamDeck-0.10.0-x64-setup.exe"],
    ["windows-arm", "v0.10.0/OpenStreamDeck-0.10.0-arm64-setup.exe"],
    ["android", "android-v0.3.0/OpenStreamDeck-0.3.0.apk"],
  ])("%s gets the file of the highest version", async (name, file) => {
    const tags = ["android-v0.3.0", "android-v0.3.0^{}", "ios-v0.11.0", "v0.10.0", "v0.10.0^{}", "v0.9.0"];
    expect(await get(name, tags, [file, "v0.9.0/OpenStreamDeck-0.9.0.dmg"])).toBe(file);
  });
  test("a tag whose files are not there yet gives the release before it", async () => {
    expect(await get("mac", ["v0.4.0", "v0.5.0"], ["OpenStreamDeck-0.4.0.dmg"])).toBe("v0.4.0/OpenStreamDeck-0.4.0.dmg");
  });
  test("any number of newer tags of other apps leave a download in place", async () => {
    const newer = Array.from({ length: 100 }, (_, index) => `v1.${index}.0`);
    expect(await get("android", ["android-v0.3.0", ...newer], ["OpenStreamDeck-0.3.0.apk"])).toBe("android-v0.3.0/OpenStreamDeck-0.3.0.apk");
  });
  test("goes to the releases page when no version has the file, or GitHub cannot say", async () => {
    expect(await get("mac", ["v0.4.0"], [])).toBe(page);
    expect(await get("mac", ["v0.3.0", "v0.4.0"], ["OpenStreamDeck-0.3.0.dmg"], 500)).toBe(page);
  });
  test("there is nothing else to download", async () => expect(await get("linux", [], [])).toBe(404));
});
