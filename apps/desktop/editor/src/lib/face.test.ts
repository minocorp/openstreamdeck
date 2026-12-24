import { describe, expect, test } from "vitest";
import type { Button } from "@/generated/Button";
import type { Preview } from "@/generated/Preview";
import { faceOf, follows, withAction, withIcon, withTitle } from "@/lib/face";

const mute: Button = { id: "1", slot: 0, title: "", action: { type: "media", key: "mute" } };
const shown: Preview = { title: "Mute", icon: { type: "builtin", name: "speaker-slash" } };

const safari = { name: "Safari", bundle_id: "com.apple.Safari", path: "/Applications/Safari.app" };
const code = { name: "Visual Studio Code", bundle_id: "com.microsoft.VSCode", path: "/Applications/Code.app" };
const installed = [safari, code];
const browser: Button = { id: "2", slot: 0, title: "Safari", icon: { type: "app_icon" }, action: { type: "open", target: safari.path } };

describe("face", () => {
  test("a key with no title or icon of its own shows what the desktop says it does", () => {
    expect(faceOf(mute, shown)).toEqual({ title: "Mute", icon: shown.icon });
    expect(faceOf({ ...mute, title: "Quiet" }, shown)).toEqual({ title: "Quiet", icon: undefined });
  });

  test("changing the title or the icon keeps the other one on the key", () => {
    expect(withTitle(mute, "Quiet", shown)).toEqual({ ...mute, title: "Quiet", icon: shown.icon });
    expect(withIcon(mute, { type: "emoji", value: "🤫" }, shown)).toEqual({ ...mute, title: "Mute", icon: { type: "emoji", value: "🤫" } });
  });

  test("clearing both goes back to following the action", () => {
    const own = withTitle(mute, "Quiet", shown);
    expect(follows(withIcon(withTitle(own, "", shown), undefined, shown))).toBe(true);
    expect(follows(withTitle(withIcon(own, undefined, shown), "", shown))).toBe(true);
  });

  test("an app key takes the next app's name and icon, and drops them with the app", () => {
    expect(withAction(browser, { type: "open", target: code.path }, installed, code)).toMatchObject({ title: code.name, icon: { type: "app_icon" } });
    expect(follows(withAction(browser, { type: "media", key: "mute" }, installed))).toBe(true);
    expect(follows(withAction(browser, { type: "open", target: "https://example.com" }, installed))).toBe(true);
  });

  test("a face the user chose stays when the action changes", () => {
    const named: Button = { ...browser, title: "Web", icon: { type: "builtin", name: "globe" } };
    expect(withAction(named, { type: "media", key: "mute" }, installed)).toMatchObject({ title: "Web", icon: named.icon });
    const renamed: Button = { ...browser, title: "Web" };
    expect(withAction(renamed, { type: "media", key: "mute" }, installed)).toMatchObject({ title: "Web", icon: undefined });
    expect(withAction({ ...mute, title: "Editor" }, { type: "open", target: code.path }, installed, code)).toMatchObject({
      title: "Editor",
      icon: { type: "app_icon" },
    });
  });
});
