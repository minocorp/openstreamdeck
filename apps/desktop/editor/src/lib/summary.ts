import type { Button } from "@/generated/Button";
import type { Platform } from "@/generated/Platform";
import { appName, fileName } from "@/lib/apps";
import { normalize, symbols } from "@/lib/hotkey";
import { t } from "@/lib/i18n";
import { countButtons } from "@/lib/model";

function clip(text: string, length: number): string {
  const line = text.split("\n")[0]?.trim() ?? "";
  return line.length > length ? line.slice(0, length - 1) + "…" : line;
}

function detail(button: Button, platform: Platform): string {
  const action = button.action;
  if (button.folder) return t.keysInside(countButtons(button));
  switch (action?.type) {
    case "hotkey":
      return symbols(normalize(action.keys, platform) ?? action.keys, platform);
    case "open":
      return action.target.includes("://") ? clip(action.target, 48) : appName(action.target) || fileName(action.target);
    case "text":
      return clip(action.text, 40);
    case "media":
      return t.media[action.key];
    case "macos_shortcut":
      return action.name;
    case "shell":
      return clip(action.command, 48);
    case "steps":
      return t.stepCount(action.steps.length);
    case "wait":
      return t.seconds(action.milliseconds / 1000);
    case "mic_mute":
    case undefined:
      return "";
  }
}

// One line saying what a key does, for its tooltip.
export function summarize(button: Button, platform: Platform = "macos"): string | null {
  const kind = button.folder ? "folder" : button.action?.type;
  if (!kind) return null;
  const what = detail(button, platform);
  return what ? t.actions[kind] + " · " + what : t.actions[kind];
}
