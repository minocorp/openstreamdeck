import type { Action } from "@/generated/Action";

// As MAX_STEPS and MAX_WAIT_MILLISECONDS in config.rs.
export const MAX_STEPS = 50;
export const MAX_WAIT_SECONDS = 60;

export type ActionKind = Action["type"];

// A shortcut with no keys cannot be saved, so it starts out as nothing until some are recorded.
export function emptyAction(kind: Exclude<ActionKind, "hotkey">): Action {
  switch (kind) {
    case "open":
      return { type: "open", target: "" };
    case "text":
      return { type: "text", text: "" };
    case "media":
      return { type: "media", key: "play_pause" };
    case "macos_shortcut":
      return { type: "macos_shortcut", name: "" };
    case "shell":
      return { type: "shell", command: "" };
    case "mic_mute":
      return { type: "mic_mute" };
    case "steps":
      return { type: "steps", steps: [] };
    case "wait":
      return { type: "wait", milliseconds: 1000 };
  }
}

export function waitMilliseconds(seconds: string): number | null {
  const value = Number(seconds);
  if (seconds.trim() === "" || !Number.isFinite(value) || value < 0 || value > MAX_WAIT_SECONDS) return null;
  return Math.round(value * 1000);
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}
