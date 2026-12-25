import { useEffect } from "react";
import type { Config } from "@/generated/Config";
import type { Page } from "@/generated/Page";
import type { Platform } from "@/generated/Platform";
import type { Step } from "@/lib/document";
import { findButton, locateButton, neighbor, profileGrid, type Direction, type Place } from "@/lib/model";

const ARROWS: Record<string, Direction> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

export function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

export function onDeck(target: EventTarget | null): boolean {
  return !(target instanceof HTMLElement) || target === document.body || target.closest("[data-deck]") !== null;
}

function isDeckKeyOrBackground(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return true;
  if (target === document.body) return true;
  if (target.closest("[data-key]") !== null) return true;
  return target.hasAttribute("data-deck");
}

function hasOpenDialog(): boolean {
  return document.querySelector("[role='dialog']") !== null;
}

export function useEditorShortcuts(options: {
  config: Config | null;
  place: Place | null;
  pages: Page[];
  safePage: number;
  platform: Platform;
  modalOpen: boolean;
  dragging: boolean;
  validSelected: string[];
  singleSelected: string | null;
  undo: () => Step;
  redo: () => Step;
  travel: (step: Step) => void;
  select: (id: string | null, mode?: "single" | "toggle" | "range") => void;
  selectMany: (ids: string[]) => void;
  setActivePage: (page: number) => void;
  openFolder: (id: string) => void;
  removeSelected: () => void;
  duplicate: (id: string) => void;
  runKey: (id: string) => Promise<void>;
  onToggleSettings: () => void;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onFocusTitle: () => void;
}) {
  const {
    config,
    place,
    pages,
    safePage,
    platform,
    modalOpen,
    dragging,
    validSelected,
    singleSelected,
    undo,
    redo,
    travel,
    select,
    selectMany,
    setActivePage,
    openFolder,
    removeSelected,
    duplicate,
    runKey,
    onToggleSettings,
    onToggleSidebar,
    onToggleInspector,
    onFocusTitle,
  } = options;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || modalOpen || dragging || hasOpenDialog()) return;
      const command = event.metaKey || event.ctrlKey;
      const letter = event.key.toLowerCase();

      if (command && !event.altKey && event.key === ",") {
        event.preventDefault();
        onToggleSettings();
        return;
      }
      if (command && event.altKey && letter === "i") {
        event.preventDefault();
        onToggleInspector();
        return;
      }

      // Never hijack native text editing shortcuts (Cmd+Z / Cmd+A / Cmd+R / Backspace) inside inputs.
      if (typing(event.target)) return;

      if (command && !event.altKey && !event.shiftKey && letter === "b") {
        event.preventDefault();
        onToggleSidebar();
        return;
      }
      if (command && !event.altKey && letter === "z") {
        event.preventDefault();
        travel(event.shiftKey ? redo() : undo());
        return;
      }
      if (platform !== "macos" && event.ctrlKey && !event.altKey && !event.shiftKey && letter === "y") {
        event.preventDefault();
        travel(redo());
        return;
      }
      if (command && !event.altKey && !event.shiftKey && letter === "a" && onDeck(event.target)) {
        const ids = (pages[safePage]?.buttons ?? []).map((button) => button.id);
        if (ids.length > 0) {
          event.preventDefault();
          selectMany(ids);
        }
        return;
      }
      if (command && !event.altKey && singleSelected && letter === "r") {
        const target = config ? findButton(config, singleSelected) : undefined;
        if (target?.action && !target.folder) {
          event.preventDefault();
          void runKey(singleSelected);
        }
        return;
      }
      if (command && !event.altKey && singleSelected && letter === "d") {
        event.preventDefault();
        duplicate(singleSelected);
        return;
      }
      if (command || event.altKey) return;

      const direction = ARROWS[event.key];
      if (direction && onDeck(event.target)) {
        const next =
          singleSelected && config && place
            ? neighbor(pages, profileGrid(config, place.profileId), singleSelected, direction)
            : pages[safePage]?.buttons[0]?.id;
        event.preventDefault();
        if (next) {
          const located = config ? locateButton(config, next) : undefined;
          if (located) setActivePage(located.cell.page);
          select(next);
        }
        return;
      }
      if (event.key === "Escape") {
        select(null);
        return;
      }
      if (validSelected.length === 0) return;

      if (event.key === "Enter" && singleSelected && isDeckKeyOrBackground(event.target) && config && place) {
        event.preventDefault();
        if (findButton(config, singleSelected)?.folder) {
          openFolder(singleSelected);
        } else {
          onFocusTitle();
        }
      } else if ((event.key === "Backspace" || event.key === "Delete") && onDeck(event.target)) {
        event.preventDefault();
        removeSelected();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    config,
    place,
    pages,
    safePage,
    platform,
    modalOpen,
    dragging,
    validSelected,
    singleSelected,
    undo,
    redo,
    travel,
    select,
    selectMany,
    setActivePage,
    openFolder,
    removeSelected,
    duplicate,
    runKey,
    onToggleSettings,
    onToggleSidebar,
    onToggleInspector,
    onFocusTitle,
  ]);
}
