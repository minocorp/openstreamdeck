import { useEffect } from "react";
import type { Config } from "@/generated/Config";
import { makeOpenKey, useInstalledApps } from "@/lib/apps";
import type { Change } from "@/lib/document";
import { withAction } from "@/lib/face";
import { firstSlot, insertCopies, updateButton, type Place } from "@/lib/model";

declare global {
  interface Window {
    __osdNativeDrop?: (payload: { paths: string[]; x: number; y: number }) => void;
    ipc?: { postMessage: (message: string) => void };
  }
}

export function useNativeDrop(options: {
  config: Config | null;
  place: Place | null;
  safePage: number;
  change: Change;
  select: (id: string | null) => void;
}) {
  const { config, place, safePage, change, select } = options;
  const installed = useInstalledApps();

  useEffect(() => {
    window.__osdNativeDrop = ({ paths, x, y }) => {
      if (!config || !place || paths.length === 0) return;
      const targetEl = document.elementFromPoint(x, y);
      const keyEl = targetEl?.closest("[data-key]");
      const cellEl = targetEl?.closest("[data-slot-cell]");

      const firstPath = paths[0];
      if (!firstPath) return;

      if (keyEl && paths.length === 1) {
        const keyId = keyEl.getAttribute("data-key");
        if (keyId) {
          const { action } = makeOpenKey(firstPath);
          change((base) => updateButton(base, keyId, (current) => withAction(current, action, installed)));
          select(keyId);
          return;
        }
      }

      const cellAttr = cellEl?.getAttribute("data-slot-cell");
      const parsed = cellAttr?.split(":").map(Number);
      const startPage = parsed && Number.isFinite(parsed[0]) ? parsed[0]! : safePage;
      const startSlot = parsed && Number.isFinite(parsed[1]) ? parsed[1]! : firstSlot(place);
      const keys = paths.filter(Boolean).map((path) => ({ id: "", slot: 0, ...makeOpenKey(path) }));
      const made = change((base) => insertCopies(base, place, keys, { page: startPage, slot: startSlot }));
      const last = made?.ids.at(-1);
      if (last) select(last);
    };
    return () => {
      delete window.__osdNativeDrop;
    };
  }, [config, place, safePage, change, select, installed]);
}
