import { useEffect } from "react";
import type { Config } from "@/generated/Config";
import { fileName, makeOpenKey } from "@/lib/apps";
import type { Change } from "@/lib/document";
import { addButton, firstSlot, insertCopy, updateButton, type Place } from "@/lib/model";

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
          const init = makeOpenKey(firstPath, fileName(firstPath));
          change((base) =>
            updateButton(base, keyId, (current) => ({
              ...current,
              title: current.title || init.title,
              action: init.action,
              icon: current.icon ?? init.icon,
            })),
          );
          select(keyId);
          return;
        }
      }

      const cellAttr = cellEl?.getAttribute("data-slot-cell");
      const parsed = cellAttr?.split(":").map(Number);
      const startPage = parsed && Number.isFinite(parsed[0]) ? parsed[0]! : safePage;
      const startSlot = parsed && Number.isFinite(parsed[1]) ? parsed[1]! : firstSlot(place);

      let lastId = "";
      change((base) => {
        let next = base;
        for (let i = 0; i < paths.length; i++) {
          const path = paths[i];
          if (!path) continue;
          const init = makeOpenKey(path, fileName(path));
          const direct = i === 0 ? addButton(next, place, { page: startPage, slot: startSlot }, init) : null;
          if (direct) {
            next = direct.config;
            lastId = direct.id;
          } else {
            const fallback = insertCopy(next, place, { id: "", slot: 0, ...init }, { page: startPage, slot: startSlot });
            if (fallback) {
              next = fallback.config;
              lastId = fallback.id;
            }
          }
        }
        return next;
      });
      if (lastId) select(lastId);
    };
    return () => {
      delete window.__osdNativeDrop;
    };
  }, [config, place, safePage, change, select]);
}
