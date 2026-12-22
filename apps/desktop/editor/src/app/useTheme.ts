import { useCallback, useEffect, useState } from "react";
import type { ThemeChoice } from "@/features/dialogs/SettingsDialog";

const THEME_STORAGE = "openstreamdeck.theme";

function readTheme(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_STORAGE);
    return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
  } catch {
    return "system";
  }
}

function prefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function useTheme(nativeWindow: boolean) {
  const [theme, setTheme] = useState<ThemeChoice>(readTheme);
  const [systemDark, setSystemDark] = useState<boolean>(prefersDark);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const resolvedTheme: "light" | "dark" = theme === "system" ? (systemDark ? "dark" : "light") : theme;

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = theme;
    }
    try {
      localStorage.setItem(THEME_STORAGE, theme);
    } catch {
      // Ignore storage quota errors in restricted webviews.
    }
  }, [theme]);

  // Keep native Windows titlebar dark/light mode synced with the resolved editor theme.
  useEffect(() => {
    if (nativeWindow) {
      window.ipc?.postMessage(`theme:${resolvedTheme}`);
    }
  }, [nativeWindow, resolvedTheme]);

  const cycleTheme = useCallback(() => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }, [resolvedTheme]);

  return { theme, setTheme, resolvedTheme, cycleTheme };
}
