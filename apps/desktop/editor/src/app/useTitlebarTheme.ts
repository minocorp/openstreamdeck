import { useEffect } from "react";

// The editor follows the system theme by itself; the native title bar on Windows has to be told.
export function useTitlebarTheme(nativeWindow: boolean) {
  useEffect(() => {
    if (!nativeWindow) return;
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const tell = () => window.ipc?.postMessage(dark.matches ? "theme:dark" : "theme:light");
    tell();
    dark.addEventListener("change", tell);
    return () => dark.removeEventListener("change", tell);
  }, [nativeWindow]);
}
