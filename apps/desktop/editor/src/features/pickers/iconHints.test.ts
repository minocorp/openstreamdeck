import { describe, expect, test } from "vitest";
import { searchIcons, suggestIcons } from "@/features/pickers/iconHints";

const ALL = [
  "app-window",
  "camera",
  "code",
  "file",
  "folder-open",
  "globe",
  "hammer",
  "keyboard",
  "rocket-launch",
  "speaker-slash",
  "terminal-window",
  "wrench",
];

describe("iconHints", () => {
  test("suggests icons from Korean title, English title, and macOS/Windows app actions", () => {
    expect(suggestIcons({ id: "1", slot: 0, title: "빌드" }, ALL)).toContain("hammer");
    expect(suggestIcons({ id: "2", slot: 0, title: "Build", action: { type: "shell", command: "cargo build" } }, ALL)).toContain(
      "terminal-window",
    );
    expect(
      suggestIcons({ id: "3", slot: 0, title: "", action: { type: "open", target: "C:\\Program Files\\Code.exe" } }, ALL),
    ).toContain("app-window");
    expect(suggestIcons({ id: "4", slot: 0, title: "", action: { type: "open", target: "https://example.com" } }, ALL)).toContain(
      "globe",
    );
  });

  test("searches icons in both Korean and English with prefix matches prioritized", () => {
    expect(searchIcons("음소거", ALL)).toEqual(["speaker-slash"]);
    expect(searchIcons("cam", ALL)).toEqual(["camera"]);
    expect(searchIcons("   ", ALL)).toEqual(ALL);
  });
});
