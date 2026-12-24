import type { Platform } from "@/generated/Platform";

const MAC_MODIFIERS = ["cmd", "ctrl", "alt", "shift"] as const;
const WIN_MODIFIERS = ["win", "ctrl", "alt", "shift"] as const;

const NAMED = ["left", "up", "right", "down", "pageup", "pagedown", "home", "end", "tab", "enter", "escape", "space", "backspace", "delete"];
const SYMBOLS = "`-=[]\\;',./";
const CODES: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  ArrowLeft: "left",
  ArrowUp: "up",
  ArrowRight: "right",
  ArrowDown: "down",
  PageUp: "pageup",
  PageDown: "pagedown",
  Home: "home",
  End: "end",
  Tab: "tab",
  Enter: "enter",
  NumpadEnter: "enter",
  Escape: "escape",
  Space: "space",
  Backspace: "backspace",
  Delete: "delete",
};
const MAC_GLYPHS: Record<string, string> = {
  cmd: "⌘",
  win: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  shift: "⇧",
  left: "←",
  up: "↑",
  right: "→",
  down: "↓",
  pageup: "⇞",
  pagedown: "⇟",
  home: "↖",
  end: "↘",
  tab: "⇥",
  enter: "↩",
  escape: "⎋",
  space: "Space",
  backspace: "⌫",
  delete: "⌦",
};
const WIN_LABELS: Record<string, string> = {
  win: "Win",
  cmd: "Win",
  ctrl: "Ctrl",
  alt: "Alt",
  shift: "Shift",
  left: "Left",
  up: "Up",
  right: "Right",
  down: "Down",
  pageup: "PgUp",
  pagedown: "PgDn",
  home: "Home",
  end: "End",
  tab: "Tab",
  enter: "Enter",
  escape: "Esc",
  space: "Space",
  backspace: "Backspace",
  delete: "Del",
};

function modifiersFor(platform: Platform): readonly string[] {
  return platform === "windows" ? WIN_MODIFIERS : MAC_MODIFIERS;
}

function isKey(name: string): boolean {
  return /^[a-z0-9]$/.test(name) || (name.length === 1 && SYMBOLS.includes(name)) || /^f([1-9]|1[0-9])$/.test(name) || NAMED.includes(name);
}

export function normalize(text: string, platform: Platform = "macos"): string | null {
  const parts = text.trim().toLowerCase().split("+");
  const key = parts.pop();
  if (key === undefined || !isKey(key)) return null;
  const modifiers = modifiersFor(platform);
  const meta = platform === "windows" ? "win" : "cmd";
  const held = new Set<string>();
  for (const raw of parts) {
    const part = raw === "cmd" || raw === "win" ? meta : raw;
    if (!modifiers.includes(part) || held.has(part)) return null;
    held.add(part);
  }
  return [...modifiers.filter((modifier) => held.has(modifier)), key].join("+");
}

function codeName(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9])$/.test(code)) return code.toLowerCase();
  return CODES[code] ?? null;
}

type Press = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

// The character the user's layout types, so that Z stays Z on QWERTZ. Where Alt, Shift on a digit or another
// script change the character, the physical key decides.
function keyName({ key, code, altKey, shiftKey }: Press): string | null {
  const typed = key.toLowerCase();
  const layout =
    !altKey && !(shiftKey && code.startsWith("Digit")) && typed.length === 1 && (/[a-z]/.test(typed) || SYMBOLS.includes(typed));
  return layout ? typed : codeName(code);
}

export function fromEvent(event: Press, platform: Platform = "macos"): string | null {
  const key = keyName(event);
  if (key === null) return null;
  const meta = platform === "windows" ? "win" : "cmd";
  const held = [event.metaKey && meta, event.ctrlKey && "ctrl", event.altKey && "alt", event.shiftKey && "shift"];
  return [...held.filter((modifier): modifier is string => typeof modifier === "string"), key].join("+");
}

export function tokens(keys: string, platform: Platform = "macos"): string[] {
  const labels = platform === "windows" ? WIN_LABELS : MAC_GLYPHS;
  return keys
    .split("+")
    .filter(Boolean)
    .map((part) => labels[part] ?? part.toUpperCase());
}

export function symbols(keys: string, platform: Platform = "macos"): string {
  const list = tokens(keys, platform);
  return platform === "windows" ? list.join("+") : list.join("");
}
