import { describe, expect, test } from "vitest";
import { t } from "@/lib/i18n";
import { summarize } from "@/lib/summary";

describe("summary", () => {
  test("summarizes each key action cleanly", () => {
    expect(summarize({ id: "1", slot: 0, title: "Blank" })).toBeNull();
    expect(summarize({ id: "2", slot: 0, title: "Shot", action: { type: "hotkey", keys: "cmd+shift+4" } }, "macos")).toBe(
      `${t.actions.hotkey} · ⌘⇧4`,
    );
    expect(summarize({ id: "3", slot: 0, title: "Shot", action: { type: "hotkey", keys: "cmd+shift+4" } }, "windows")).toBe(
      `${t.actions.hotkey} · Win+Shift+4`,
    );
    expect(summarize({ id: "4", slot: 0, title: "App", action: { type: "open", target: "/Applications/Safari.app" } })).toBe(
      `${t.actions.open} · Safari`,
    );
    expect(summarize({ id: "5", slot: 0, title: "Mute", action: { type: "media", key: "mute" } })).toBe(
      `${t.actions.media} · ${t.media.mute}`,
    );
    expect(
      summarize({
        id: "6",
        slot: 0,
        title: "Folder",
        folder: { pages: [{ buttons: [{ id: "c1", slot: 1, title: "A" }] }] },
      }),
    ).toBe(`${t.actions.folder} · ${t.keysInside(1)}`);
  });
});
