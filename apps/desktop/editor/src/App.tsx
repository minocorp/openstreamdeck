import { WarningCircleIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Pending } from "./ActionPicker";
import { api, ApiError, describe, launch } from "./api";
import { Deck } from "./Deck";
import { Devices } from "./Devices";
import { useDocument, type Step } from "./document";
import type { Button as Key } from "./generated/Button";
import { t } from "./i18n";
import { KeyInspector, type Run } from "./KeyInspector";
import {
  addButton,
  addPage,
  addProfile,
  changedButton,
  duplicateButton,
  findButton,
  firstSlot,
  insertCopy,
  locateButton,
  moveButton,
  neighbor,
  pagesAt,
  profileOf,
  removeButton,
  removePage,
  resizeGrid,
  type Direction,
  type Place,
} from "./model";
import { ProfileInspector } from "./ProfileInspector";
import { Sidebar } from "./Sidebar";
import { Alert, AlertAction, AlertTitle } from "./ui/alert";
import { Button } from "./ui/button";

type Screen = { kind: "profile"; place: Place } | { kind: "devices"; pairNow: boolean };

const ARROWS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

// Arrows and Return belong to the deck unless another control has the focus.
function onDeck(target: EventTarget | null): boolean {
  return !(target instanceof HTMLElement) || target === document.body || target.closest("[data-deck]") !== null;
}

function samePlace(a: Place, b: Place): boolean {
  return a.profileId === b.profileId && a.folders.join("/") === b.folders.join("/");
}

// The clipboard holds a key as it would appear in config.json, without its id and slot.
function keyText(key: Key): string {
  return JSON.stringify({ ...key, id: undefined, slot: undefined }, null, 2);
}

function readKey(text: string): Key | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const key = value as Partial<Key>;
    if (!("title" in key || "action" in key || "folder" in key || "icon" in key)) return null;
    return { id: "", slot: 0, title: typeof key.title === "string" ? key.title : "", icon: key.icon, background_color: key.background_color, action: key.action, folder: key.folder };
  } catch {
    return null;
  }
}

export function App() {
  const { config, previews, platform, error, setError, change, undo, redo } = useDocument();
  const [screen, setScreen] = useState<Screen | null>(
    launch.screen === "pair" || launch.screen === "devices" ? { kind: "devices", pairNow: launch.screen === "pair" } : null,
  );
  const [selected, setSelected] = useState<string | null>(null);
  // The key just made from an empty slot, so the inspector can put the cursor where typing starts.
  const [fresh, setFresh] = useState<{ id: string; pending?: Pending } | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const clip = useRef<Key | null>(null);
  const [canPaste, setCanPaste] = useState(false);

  let current: Screen | null = screen ?? (config ? { kind: "profile", place: { profileId: config.default_profile_id, folders: [] } } : null);
  if (config && current?.kind === "profile" && !pagesAt(config, current.place)) {
    current = profileOf(config, current.place.profileId)
      ? { kind: "profile", place: { ...current.place, folders: [] } }
      : { kind: "profile", place: { profileId: config.default_profile_id, folders: [] } };
  }
  const place = current?.kind === "profile" ? current.place : null;
  const pages = config && place ? (pagesAt(config, place) ?? []) : [];

  const select = useCallback((id: string | null) => {
    setSelected(id);
    setFresh(null);
    setRun((last) => (last?.id === id ? last : null));
  }, []);

  const reveal = useCallback(
    (id: string, where: Place) => {
      setScreen({ kind: "profile", place: where });
      select(id);
    },
    [select],
  );

  const removeKey = useCallback(
    (id: string) => {
      change((base) => removeButton(base, id));
      select(null);
    },
    [change, select],
  );

  const duplicate = useCallback(
    (id: string) => {
      let made = "";
      change((base) => {
        const copy = duplicateButton(base, id);
        made = copy?.id ?? "";
        return copy?.config ?? null;
      });
      if (made) select(made);
    },
    [change, select],
  );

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

  const paste = useCallback(
    (key: Key) => {
      if (!config || !place) return;
      const at = selected ? locateButton(config, selected) : undefined;
      const start = at && samePlace(at.place, place) ? { page: at.cell.page, slot: at.cell.slot + 1 } : { page: 0, slot: firstSlot(place) };
      let made = "";
      change((base) => {
        const copy = insertCopy(base, place, key, start);
        made = copy?.id ?? "";
        return copy?.config ?? null;
      });
      if (made) select(made);
    },
    [config, place, selected, change, select],
  );

  const runKey = useCallback(async (id: string) => {
    setRun({ id, status: "running" });
    try {
      await api.press(id);
      setRun({ id, status: "ok" });
    } catch (failure) {
      setRun({ id, status: "failed", message: failure instanceof ApiError && failure.status === 422 ? failure.message : describe(failure) });
    }
  }, []);

  // After undo or redo, show the key that changed, wherever it is.
  const travel = useCallback(
    (step: Step) => {
      if (!step) return;
      const changed = changedButton(step.before, step.after);
      const found = changed ? locateButton(step.after, changed) : undefined;
      if (found) return reveal(found.button.id, found.place);
      const gone = changedButton(step.after, step.before);
      const was = gone ? locateButton(step.before, gone) : undefined;
      if (was) setScreen({ kind: "profile", place: was.place });
      if (gone) select(null);
    },
    [reveal, select],
  );

  useEffect(() => {
    if (run?.status !== "ok") return;
    const timer = window.setTimeout(() => setRun(null), 2500);
    return () => window.clearTimeout(timer);
  }, [run]);

  useEffect(() => {
    if (selected) document.querySelector("[data-key='" + CSS.escape(selected) + "']")?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const command = event.metaKey || event.ctrlKey;
      const letter = event.key.toLowerCase();
      if (command && letter === "z") {
        event.preventDefault();
        travel(event.shiftKey ? redo() : undo());
        return;
      }
      if (command && selected && letter === "r") {
        event.preventDefault();
        void runKey(selected);
        return;
      }
      if (typing(event.target)) return;
      if (command && selected && letter === "d") {
        event.preventDefault();
        duplicate(selected);
        return;
      }
      if (command || event.altKey) return;
      const direction = ARROWS[event.key];
      if (direction && onDeck(event.target)) {
        const next = selected && config ? neighbor(pages, config.grid, selected, direction) : pages.flatMap((page) => page.buttons)[0]?.id;
        event.preventDefault();
        if (next) select(next);
        return;
      }
      if (!selected) return;
      if (event.key === "Enter" && onDeck(event.target) && config && place) {
        event.preventDefault();
        if (findButton(config, selected)?.folder) {
          setScreen({ kind: "profile", place: { ...place, folders: [...place.folders, selected] } });
          select(null);
        } else {
          document.querySelector<HTMLInputElement>("[data-title-field]")?.focus();
        }
      } else if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        removeKey(selected);
      } else if (event.key === "Escape") {
        select(null);
      }
    };
    const onCopy = (event: ClipboardEvent, cut: boolean) => {
      if (typing(event.target) || !selected || window.getSelection()?.toString()) return;
      const text = copyKey(selected);
      if (!text) return;
      event.clipboardData?.setData("text/plain", text);
      event.preventDefault();
      if (cut) removeKey(selected);
    };
    const copy = (event: ClipboardEvent) => onCopy(event, false);
    const cut = (event: ClipboardEvent) => onCopy(event, true);
    const onPaste = (event: ClipboardEvent) => {
      if (typing(event.target)) return;
      const key = readKey(event.clipboardData?.getData("text/plain") ?? "");
      if (!key) return;
      event.preventDefault();
      paste(key);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("copy", copy);
    document.addEventListener("cut", cut);
    document.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("copy", copy);
      document.removeEventListener("cut", cut);
      document.removeEventListener("paste", onPaste);
    };
  }, [undo, redo, travel, selected, pages, config, place, select, removeKey, duplicate, runKey, copyKey, paste]);

  const showProfile = useCallback(
    (profileId: string) => {
      setScreen({ kind: "profile", place: { profileId, folders: [] } });
      select(null);
    },
    [select],
  );

  const banner = error && (
    <Alert variant="destructive">
      <WarningCircleIcon weight="fill" />
      <AlertTitle>{error}</AlertTitle>
      <AlertAction>
        <Button size="sm" variant="ghost" onClick={() => setError(null)}>
          {t.dismiss}
        </Button>
      </AlertAction>
    </Alert>
  );

  if (!config || !current) {
    return <main className="grid h-screen place-items-center p-8">{banner && <div className="w-full max-w-md">{banner}</div>}</main>;
  }

  const sidebar = (
    <Sidebar
      config={config}
      current={current.kind === "profile" ? current.place.profileId : null}
      change={change}
      onProfile={showProfile}
      onAddProfile={() => {
        let created = "";
        change((base) => {
          const result = addProfile(base, t.newProfile);
          created = result.id;
          return result.config;
        });
        if (created) showProfile(created);
      }}
      onDevices={() => {
        setScreen({ kind: "devices", pairNow: false });
        select(null);
      }}
    />
  );

  if (current.kind === "devices" || !place) {
    return (
      <div className="grid h-screen grid-cols-[208px_minmax(0,1fr)] grid-rows-1">
        {sidebar}
        <main className="overflow-y-auto">
          {banner && <div className="px-8 pt-4">{banner}</div>}
          <Devices pairNow={current.kind === "devices" && current.pairNow} onError={setError} />
        </main>
      </div>
    );
  }

  const profile = profileOf(config, place.profileId);
  const go = (folders: string[]) => {
    setScreen({ kind: "profile", place: { ...place, folders } });
    select(null);
  };
  const trail = [profile?.name || t.newProfile, ...place.folders.map((id) => findButton(config, id)?.title || t.actions.folder)];
  const button = selected ? findButton(config, selected) : undefined;

  return (
    <div className="grid h-screen grid-cols-[208px_minmax(0,1fr)_288px] grid-rows-1">
      {sidebar}
      <main className="overflow-y-auto bg-deck text-deck-foreground [color-scheme:dark]">
        {banner && <div className="sticky top-0 z-10 px-8 pt-4">{banner}</div>}
        <Deck
          trail={trail}
          inFolder={place.folders.length > 0}
          pages={pages}
          grid={config.grid}
          previews={previews}
          platform={platform}
          selected={button ? button.id : null}
          canPaste={canPaste}
          onSelect={select}
          onCreate={(cell, { key, pending }) => {
            let created = "";
            change((base) => {
              const result = addButton(base, place, cell, key);
              created = result?.id ?? "";
              return result?.config ?? null;
            });
            if (!created) return;
            select(created);
            setFresh(pending ? { id: created, pending } : { id: created });
          }}
          onOpen={(id) => go([...place.folders, id])}
          onRemove={removeKey}
          onDuplicate={duplicate}
          onCopy={(id, cut) => {
            const text = copyKey(id);
            if (text) void navigator.clipboard?.writeText(text).catch(() => undefined);
            if (cut) removeKey(id);
          }}
          onPaste={() => clip.current && paste(clip.current)}
          onRun={(id) => void runKey(id)}
          onTrail={(depth) => go(place.folders.slice(0, depth))}
          onAddPage={() => change((base) => addPage(base, place))}
          onRemovePage={(page) => change((base) => removePage(base, place, page))}
          onMove={(id, target) => change((base) => moveButton(base, place, id, target))}
          onGrid={(grid) => {
            let moved = 0;
            change((base) => {
              const resized = resizeGrid(base, grid);
              moved = resized.moved;
              return resized.config;
            });
            return moved;
          }}
          onError={setError}
        />
      </main>
      <aside className="overflow-y-auto border-l bg-background" aria-label={button ? t.name : t.profileName}>
        {button ? (
          <KeyInspector
            key={button.id}
            button={button}
            preview={previews[button.id]}
            platform={platform}
            fresh={fresh?.id === button.id}
            pending={fresh?.id === button.id ? fresh.pending : undefined}
            run={run?.id === button.id ? run : undefined}
            change={change}
            onRun={() => void runKey(button.id)}
            onOpenFolder={(id) => go([...place.folders, id])}
            onDelete={() => removeKey(button.id)}
            onError={setError}
          />
        ) : (
          profile && (
            <ProfileInspector
              key={profile.id}
              profile={profile}
              isDefault={profile.id === config.default_profile_id}
              canDelete={config.profiles.length > 1}
              change={change}
              onDeleted={() => setScreen(null)}
            />
          )
        )}
      </aside>
    </div>
  );
}
