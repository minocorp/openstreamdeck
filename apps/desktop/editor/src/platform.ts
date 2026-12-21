import type { Platform } from "./generated/Platform";

export function detectPlatform(): Platform {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("Windows") ? "windows" : "macos";
}

const MAC_SHORTCUTS = {
  run: "⌘R",
  cut: "⌘X",
  copy: "⌘C",
  paste: "⌘V",
  duplicate: "⌘D",
  delete: "⌫",
  open: "↩",
} as const;

const WIN_SHORTCUTS = {
  run: "Ctrl+R",
  cut: "Ctrl+X",
  copy: "Ctrl+C",
  paste: "Ctrl+V",
  duplicate: "Ctrl+D",
  delete: "Del",
  open: "Enter",
} as const;

export type EditorShortcut = keyof typeof MAC_SHORTCUTS;

export function shortcutBadge(platform: Platform, shortcut: EditorShortcut): string {
  return (platform === "windows" ? WIN_SHORTCUTS : MAC_SHORTCUTS)[shortcut];
}
