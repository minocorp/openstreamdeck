import { useEffect, useState } from "react";
import type { InstalledApp } from "@/generated/InstalledApp";
import { api, appIconUrl } from "@/lib/api";
import type { NewButton } from "@/lib/model";

let installed: Promise<InstalledApp[]> | null = null;
const icons = new Map<string, Promise<string | null>>();

export function useInstalledApps(): InstalledApp[] {
  const [apps, setApps] = useState<InstalledApp[]>([]);
  useEffect(() => {
    installed ??= api.installedApps().catch(() => {
      installed = null;
      return [];
    });
    let live = true;
    void installed.then((loaded) => live && setApps(loaded));
    return () => {
      live = false;
    };
  }, []);
  return apps;
}

export function fetchAppIcon(path: string): Promise<string | null> {
  const cached = icons.get(path);
  if (cached) return cached;
  const pending = appIconUrl(path).then((url) => {
    // Only cache successful icons so transient failures recover on subsequent renders.
    if (!url) icons.delete(path);
    return url;
  });
  icons.set(path, pending);
  return pending;
}

export function isUrl(target: string): boolean {
  return target.includes("://") || target.startsWith("mailto:");
}

export function isAppPath(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith(".app") || lower.endsWith(".exe") || lower.endsWith(".lnk") || lower.startsWith("shell:appsfolder\\");
}

export function appName(path: string): string {
  const name = fileName(path);
  const lower = name.toLowerCase();
  if (lower.endsWith(".app") || lower.endsWith(".exe") || lower.endsWith(".lnk")) {
    return name.slice(0, -4);
  }
  return "";
}

export function fileName(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) ?? path;
}

export function displayName(path: string, installedApps?: InstalledApp[]): string {
  const match = installedApps?.find((app) => app.path === path);
  if (match) return match.name;
  return appName(path) || fileName(path);
}

export function shortPath(path: string | undefined): string {
  if (!path) return "~";
  return path.replace(/^\/Users\/[^/]+/, "~").replace(/^[A-Za-z]:\\Users\\[^\\]+/i, "~");
}

// An app comes with a name of its own; anything else is named after the action.
export function makeOpenKey(path: string): NewButton {
  const name = appName(path);
  return { title: name, action: { type: "open", target: path }, icon: name ? { type: "app_icon" } : undefined };
}

export function makeAppKey(app: InstalledApp): NewButton {
  return { title: app.name, action: { type: "open", target: app.path }, icon: { type: "app_icon" } };
}
