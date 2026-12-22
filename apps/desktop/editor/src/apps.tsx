import { cn } from "cn";
import { useEffect, useRef, useState } from "react";
import { api, appIconUrl } from "./api";
import type { InstalledApp } from "./generated/InstalledApp";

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

export function displayName(path: string, installed?: InstalledApp[]): string {
  const match = installed?.find((app) => app.path === path);
  if (match) return match.name;
  return appName(path) || fileName(path);
}

// The Finder icon of an app or file, fetched once it scrolls into view.
export function AppIcon({ path, className }: { path: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !path) return;
    let live = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      let pending = icons.get(path);
      if (!pending) {
        pending = appIconUrl(path);
        icons.set(path, pending);
      }
      void pending.then((url) => live && setSrc(url));
    });
    observer.observe(node);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [path]);
  return (
    <span ref={ref} aria-hidden="true" className={cn("inline-block size-4 shrink-0", className)}>
      {src && <img src={src} alt="" className="size-full" draggable={false} />}
    </span>
  );
}
