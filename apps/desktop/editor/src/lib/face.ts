import type { Action } from "@/generated/Action";
import type { Button } from "@/generated/Button";
import type { Icon } from "@/generated/Icon";
import type { InstalledApp } from "@/generated/InstalledApp";
import type { Platform } from "@/generated/Platform";
import type { Preview } from "@/generated/Preview";
import { displayName, isAppPath } from "@/lib/apps";
import { t } from "@/lib/i18n";
import { summarize } from "@/lib/summary";

export type Face = { title: string; icon: Icon | undefined };

// A key with neither a title nor an icon of its own shows what its action does; the desktop works out what that is.
export function follows(button: Button): boolean {
  return button.title === "" && button.icon === undefined;
}

export function faceOf(button: Button, preview: Preview | undefined): Face {
  return follows(button) ? { title: preview?.title ?? "", icon: preview?.icon } : { title: button.title, icon: button.icon };
}

// A microphone key wears the color of the microphone's state, which only the desktop knows.
export function colorOf(button: Button, preview: Preview | undefined): string | undefined {
  return button.action?.type === "mic_mute" ? preview?.background_color : button.background_color;
}

export function keyName(button: Button, preview: Preview | undefined, platform: Platform): string {
  return faceOf(button, preview).title || summarize(button, platform) || t.blankKey;
}

// Changing one half of a face keeps the other half as it was shown.
export function withTitle(button: Button, title: string, preview: Preview | undefined): Button {
  return { ...button, title, icon: faceOf(button, preview).icon };
}

export function withIcon(button: Button, icon: Icon | undefined, preview: Preview | undefined): Button {
  return { ...button, icon, title: faceOf(button, preview).title };
}

// A key named after the app it opens takes the next app's name with it, and gives it up with the app.
export function withAction(button: Button, action: Action | undefined, installed: InstalledApp[], app?: InstalledApp): Button {
  const before = button.action?.type === "open" ? button.action.target : "";
  const wearsApp = button.icon?.type === "app_icon" && button.title === displayName(before, installed);
  if (follows(button) || wearsApp) {
    return { ...button, action, title: app?.name ?? "", icon: app ? { type: "app_icon" } : undefined };
  }
  const opensApp = action?.type === "open" && isAppPath(action.target);
  const icon = app ? (button.icon ?? { type: "app_icon" }) : button.icon?.type === "app_icon" && !opensApp ? undefined : button.icon;
  return { ...button, action, icon };
}
