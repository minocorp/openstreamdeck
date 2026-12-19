export const MODIFIERS = ["cmd", "ctrl", "alt", "shift"] as const;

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
const GLYPHS: Record<string, string> = {
  cmd: "⌘",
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

function isKey(name: string): boolean {
  return /^[a-z0-9]$/.test(name) || (name.length === 1 && SYMBOLS.includes(name)) || /^f([1-9]|1[0-9])$/.test(name) || NAMED.includes(name);
}

export function normalize(text: string): string | null {
  const parts = text.trim().toLowerCase().split("+");
  const key = parts.pop();
  if (key === undefined || !isKey(key)) return null;
  const held = new Set<string>();
  for (const part of parts) {
    if (!(MODIFIERS as readonly string[]).includes(part) || held.has(part)) return null;
    held.add(part);
  }
  return [...MODIFIERS.filter((modifier) => held.has(modifier)), key].join("+");
}

function keyName(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9])$/.test(code)) return code.toLowerCase();
  return CODES[code] ?? null;
}

export function fromEvent(event: Pick<KeyboardEvent, "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): string | null {
  const key = keyName(event.code);
  if (key === null) return null;
  const held = [event.metaKey && "cmd", event.ctrlKey && "ctrl", event.altKey && "alt", event.shiftKey && "shift"];
  return [...held.filter((modifier): modifier is string => typeof modifier === "string"), key].join("+");
}

export function symbols(keys: string): string {
  return keys
    .split("+")
    .map((part) => GLYPHS[part] ?? part.toUpperCase())
    .join("");
}
