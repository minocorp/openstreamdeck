import { expect, test } from "vitest";
import { fromEvent, normalize, symbols } from "./hotkey";
import type { Platform } from "./generated/Platform";

const press = (code: string, held: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}, platform: Platform = "macos") =>
  fromEvent({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held }, platform);

test("normalizes the documented notation", () => {
  expect(normalize("Shift+CMD+4")).toBe("cmd+shift+4");
  expect(normalize("f5")).toBe("f5");
  expect(normalize("ctrl+alt+pagedown")).toBe("ctrl+alt+pagedown");
  expect(normalize("cmd+\\")).toBe("cmd+\\");
  expect(normalize("Shift+WIN+S", "windows")).toBe("win+shift+s");
  expect(normalize("cmd+shift+4", "windows")).toBeNull();
  for (const invalid of ["", "cmd+", "hyper+a", "cmd+cmd+a", "f20", "f0", "ab", "ctrl k"]) expect(normalize(invalid)).toBeNull();
});

test("records physical keys from keyboard events", () => {
  expect(press("Digit4", { metaKey: true, shiftKey: true })).toBe("cmd+shift+4");
  expect(press("KeyE", { metaKey: true }, "windows")).toBe("win+e");
  expect(press("KeyK", { ctrlKey: true, altKey: true })).toBe("ctrl+alt+k");
  expect(press("BracketLeft")).toBe("[");
  expect(press("ArrowLeft", { metaKey: true })).toBe("cmd+left");
  expect(press("F12")).toBe("f12");
  expect(press("MetaLeft", { metaKey: true })).toBeNull();
});

test("shows shortcuts in platform notation", () => {
  expect(symbols("cmd+shift+4", "macos")).toBe("⌘⇧4");
  expect(symbols("ctrl+alt+left", "macos")).toBe("⌃⌥←");
  expect(symbols("f5", "macos")).toBe("F5");
  expect(symbols("win+shift+s", "windows")).toBe("Win+Shift+S");
  expect(symbols("ctrl+alt+delete", "windows")).toBe("Ctrl+Alt+Del");
  expect(symbols("f5", "windows")).toBe("F5");
});
