import { expect, test } from "vitest";
import { fromEvent, normalize, symbols } from "./hotkey";

const press = (code: string, held: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) =>
  fromEvent({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held });

test("normalizes the documented notation", () => {
  expect(normalize("Shift+CMD+4")).toBe("cmd+shift+4");
  expect(normalize("f5")).toBe("f5");
  expect(normalize("ctrl+alt+pagedown")).toBe("ctrl+alt+pagedown");
  expect(normalize("cmd+\\")).toBe("cmd+\\");
  for (const invalid of ["", "cmd+", "hyper+a", "cmd+cmd+a", "f20", "f0", "ab", "ctrl k"]) expect(normalize(invalid)).toBeNull();
});

test("records physical keys from keyboard events", () => {
  expect(press("Digit4", { metaKey: true, shiftKey: true })).toBe("cmd+shift+4");
  expect(press("KeyK", { ctrlKey: true, altKey: true })).toBe("ctrl+alt+k");
  expect(press("BracketLeft")).toBe("[");
  expect(press("ArrowLeft", { metaKey: true })).toBe("cmd+left");
  expect(press("F12")).toBe("f12");
  expect(press("MetaLeft", { metaKey: true })).toBeNull();
});

test("shows shortcuts with Mac symbols", () => {
  expect(symbols("cmd+shift+4")).toBe("⌘⇧4");
  expect(symbols("ctrl+alt+left")).toBe("⌃⌥←");
  expect(symbols("f5")).toBe("F5");
});
