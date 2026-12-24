import { useCallback, useEffect, useRef, useState } from "react";
import { typing } from "@/app/useEditorShortcuts";
import type { Button as Key } from "@/generated/Button";
import type { Config } from "@/generated/Config";
import type { Preview } from "@/generated/Preview";
import { api, describe } from "@/lib/api";
import type { Change } from "@/lib/document";
import { withIcon } from "@/lib/face";
import { firstSlot, inDeckOrder, insertCopies, updateButton, type Cell, type Place } from "@/lib/model";

function samePlace(a: Place, b: Place): boolean {
  return a.profileId === b.profileId && a.folders.join("/") === b.folders.join("/");
}

function keysText(keys: Key[]): string {
  const plain = keys.map((key) => ({ ...key, id: undefined, slot: undefined }));
  return JSON.stringify(plain.length === 1 ? plain[0] : plain, null, 2);
}

function readKey(value: unknown): Key | null {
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
}

function readKeys(text: string): Key[] | null {
  try {
    const value: unknown = JSON.parse(text);
    const keys = (Array.isArray(value) ? value : [value]).map(readKey);
    return keys.length > 0 && keys.every((key) => key !== null) ? keys : null;
  } catch {
    return null;
  }
}

export function useClipboard(options: {
  config: Config | null;
  previews: Record<string, Preview>;
  place: Place | null;
  safePage: number;
  selected: string[];
  selectedEmpty: Cell | null;
  modalOpen: boolean;
  change: Change;
  selectMany: (ids: string[]) => void;
  removeKeys: (ids: string[]) => void;
  onError: (message: string) => void;
}) {
  const { config, previews, place, safePage, selected, selectedEmpty, modalOpen, change, selectMany, removeKeys, onError } = options;
  const clip = useRef<Key[]>([]);
  const [canPaste, setCanPaste] = useState(false);

  const copyKeys = useCallback(
    (ids: string[]): string | null => {
      const keys = config ? inDeckOrder(config, ids).map(({ button }) => button) : [];
      if (keys.length === 0) return null;
      clip.current = keys;
      setCanPaste(true);
      return keysText(keys);
    },
    [config],
  );

  const copyToClipboard = useCallback(
    (ids: string[], cut: boolean) => {
      const text = copyKeys(ids);
      if (text) void navigator.clipboard?.writeText(text).catch(() => undefined);
      if (cut) removeKeys(ids);
    },
    [copyKeys, removeKeys],
  );

  const paste = useCallback(
    (keys: Key[], cell?: Cell) => {
      if (!config || !place) return;
      const last = inDeckOrder(config, selected).at(-1);
      const start =
        cell ??
        selectedEmpty ??
        (last && samePlace(last.place, place)
          ? { page: last.cell.page, slot: last.cell.slot + 1 }
          : { page: safePage, slot: firstSlot(place) });
      const made = change((base) => insertCopies(base, place, keys, start));
      if (made) selectMany(made.ids);
    },
    [config, place, selected, selectedEmpty, safePage, change, selectMany],
  );

  const pasteFromClip = useCallback((cell?: Cell) => paste(clip.current, cell), [paste]);

  useEffect(() => {
    const onCopy = (event: ClipboardEvent, cut: boolean) => {
      if (modalOpen || typing(event.target) || window.getSelection()?.toString()) return;
      const text = copyKeys(selected);
      if (!text) return;
      event.clipboardData?.setData("text/plain", text);
      event.preventDefault();
      if (cut) removeKeys(selected);
    };
    const copy = (event: ClipboardEvent) => onCopy(event, false);
    const cut = (event: ClipboardEvent) => onCopy(event, true);

    const onPaste = (event: ClipboardEvent) => {
      if (modalOpen || typing(event.target)) return;
      const picture = [...(event.clipboardData?.items ?? [])].find((item) => item.type.startsWith("image/"))?.getAsFile();
      const [only] = selected;
      if (picture && only && selected.length === 1) {
        event.preventDefault();
        void api
          .upload(picture)
          .then(({ path, opaque }) => {
            change((base) =>
              updateButton(base, only, (current) => withIcon(current, { type: "image", path, fill: opaque }, previews[only])),
            );
          })
          .catch((failure: unknown) => onError(describe(failure)));
        return;
      }
      const keys = readKeys(event.clipboardData?.getData("text/plain") ?? "");
      if (!keys) return;
      event.preventDefault();
      paste(keys);
    };

    document.addEventListener("copy", copy);
    document.addEventListener("cut", cut);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", copy);
      document.removeEventListener("cut", cut);
      document.removeEventListener("paste", onPaste);
    };
  }, [modalOpen, selected, previews, copyKeys, removeKeys, paste, change, onError]);

  return { canPaste, copyToClipboard, pasteFromClip };
}
