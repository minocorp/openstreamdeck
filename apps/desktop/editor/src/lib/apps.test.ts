import { describe, expect, test } from "vitest";
import { appName, displayName, fileName, isAppPath, isUrl, makeOpenKey, shortPath } from "@/lib/apps";

describe("apps", () => {
  test("detects URLs and macOS/Windows app paths", () => {
    expect(isUrl("https://example.com")).toBe(true);
    expect(isUrl("mailto:hi@example.com")).toBe(true);
    expect(isUrl("/Applications/Safari.app")).toBe(false);

    expect(isAppPath("/Applications/Safari.app")).toBe(true);
    expect(isAppPath("C:\\Program Files\\App\\Code.exe")).toBe(true);
    expect(isAppPath("C:\\Users\\mino\\Desktop\\App.lnk")).toBe(true);
    expect(isAppPath("shell:AppsFolder\\Microsoft.WindowsTerminal_8wekyb3d8bbwe!App")).toBe(true);
    expect(isAppPath("/Users/mino/Documents/notes.md")).toBe(false);
  });

  test("extracts file names, app names, and shortened home paths on both platforms", () => {
    expect(fileName("/Users/mino/Projects/")).toBe("Projects");
    expect(fileName("C:\\Users\\mino\\Desktop\\Code.exe")).toBe("Code.exe");
    expect(appName("/Applications/Safari.app")).toBe("Safari");
    expect(appName("C:\\Program Files\\Code\\Code.exe")).toBe("Code");
    expect(appName("/Users/mino/notes.txt")).toBe("");
    expect(shortPath("/Users/mino/workspace/app")).toBe("~/workspace/app");
    expect(shortPath("C:\\Users\\mino\\workspace\\app")).toBe("~\\workspace\\app");
    expect(shortPath(undefined)).toBe("~");
  });

  test("prefers installed app display name and builds open keys consistently", () => {
    const installed = [{ name: "Visual Studio Code", bundle_id: "com.microsoft.VSCode", path: "C:\\Code.exe" }];
    expect(displayName("C:\\Code.exe", installed)).toBe("Visual Studio Code");
    expect(displayName("/Applications/Safari.app", installed)).toBe("Safari");

    expect(makeOpenKey("/Applications/Safari.app")).toEqual({
      title: "Safari",
      action: { type: "open", target: "/Applications/Safari.app" },
      icon: { type: "app_icon" },
    });
    expect(makeOpenKey("/Users/mino/Docs", "Docs")).toEqual({
      title: "Docs",
      action: { type: "open", target: "/Users/mino/Docs" },
      icon: undefined,
    });
  });
});
