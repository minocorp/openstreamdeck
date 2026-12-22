import { useCallback, useEffect, useRef, useState } from "react";
import { typing } from "@/app/useEditorShortcuts";
import type { Button as Key } from "@/generated/Button";
import type { Config } from "@/generated/Config";
import { api, describe } from "@/lib/api";
import type { Change } from "@/lib/document";
import { findButton, firstSlot, insertCopy, locateButton, updateButton, type Cell, type Place } from "@/lib/model";

function samePlace(a: Place, b: Place): boolean {
  return a.profileId === b.profileId && a.folders.join("/") === b.folders.join("/");
}

function keyText(key: Key): string {
  return JSON.stringify({ ...key, id: undefined, slot: undefined }, null, 2);
}

function readKey(text: string): Key | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const key = value as Partial<Key>;
    if (!("title" in key || "action" in key || "folder" in key || "icon" in key)) return null;
    return {
      id: "",
      slot: 0,
      title: typeof key.title === "string" ? key.title : "",
      icon: key.icon,
      background_color: key.background_color,
      action: key.action,
      folder: key.folder,
    };
  } catch {
    return null;
  }
}

export function useClipboard(options: {
  config: Config | null;
  place: Place | null;
  safePage: number;
  singleSelected: string | null;
  selectedEmpty: Cell | null;
  modalOpen: boolean;
  change: Change;
  select: (id: string | null) => void;
  removeKey: (id: string) => void;
  onError: (message: string) => void;
}) {
  const { config, place, safePage, singleSelected, selectedEmpty, modalOpen, change, select, removeKey, onError } = options;
  const clip = useRef<Key | null>(null);
  const [canPaste, setCanPaste] = useState(false);

  const copyKey = useCallback(
    (id: string): string | null => {
      const key = config && findButton(config, id);
      if (!key) return null;
      clip.current = key;
      setCanPaste(true);
      return keyText(key);
    },
    [config],
  );

  const copyToClipboard = useCallback(
    (id: string, cut: boolean) => {
      const text = copyKey(id);
      if (text) void navigator.clipboard?.writeText(text).catch(() => undefined);
      if (cut) removeKey(id);
    },
    [copyKey, removeKey],
  );

  const paste = useCallback(
    (key: Key) => {
      if (!config || !place) return;
      const at = singleSelected ? locateButton(config, singleSelected) : undefined;
      const start =
        selectedEmpty ??
        (at && samePlace(at.place, place) ? { page: at.cell.page, slot: at.cell.slot + 1 } : { page: safePage, slot: firstSlot(place) });
      let made = "";
      change((base) => {
        const copy = insertCopy(base, place, key, start);
        made = copy?.id ?? "";
        return copy?.config ?? null;
      });
      if (made) select(made);
    },
    [config, place, singleSelected, selectedEmpty, safePage, change, select],
  );

  const pasteFromClip = useCallback(() => {
    if (clip.current) paste(clip.current);
  }, [paste]);

  useEffect(() => {
    const onCopy = (event: ClipboardEvent, cut: boolean) => {
      if (modalOpen || typing(event.target) || !singleSelected || window.getSelection()?.toString()) return;
      const text = copyKey(singleSelected);
      if (!text) return;
      event.clipboardData?.setData("text/plain", text);
      event.preventDefault();
      if (cut) removeKey(singleSelected);
    };
    const copy = (event: ClipboardEvent) => onCopy(event, false);
    const cut = (event: ClipboardEvent) => onCopy(event, true);

    const onPaste = (event: ClipboardEvent) => {
      if (modalOpen || typing(event.target)) return;
      const items = event.clipboardData?.items;
      if (items && singleSelected) {
        for (const item of items) {
          if (item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) {
              event.preventDefault();
              void api
                .upload(file)
                .then(({ path, opaque }) => {
                  change((base) =>
                    updateButton(base, singleSelected, (current) => ({ ...current, icon: { type: "image", path, fill: opaque } })),
                  );
                })
                .catch((failure: unknown) => onError(describe(failure)));
              return;
            }
          }
        }
      }
      const key = readKey(event.clipboardData?.getData("text/plain") ?? "");
      if (!key) return;
      event.preventDefault();
      paste(key);
    };

    document.addEventListener("copy", copy);
    document.addEventListener("cut", cut);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", copy);
      document.removeEventListener("cut", cut);
      document.removeEventListener("paste", onPaste);
    };
  }, [modalOpen, singleSelected, copyKey, removeKey, paste, change, onError]);

  return { canPaste, copyToClipboard, pasteFromClip };
}
