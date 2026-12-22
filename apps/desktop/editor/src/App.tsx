import { DndContext, DragOverlay, PointerSensor, pointerWithin, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionPicker, type Choice, type NewKey, type Pending } from "./ActionPicker";
import { api, ApiError, describe, launch, subscribeEvents } from "./api";
import { appName, fileName, isAppPath } from "./apps";
import { BulkInspector } from "./BulkInspector";
import { Deck } from "./Deck";
import { DevicesDialog } from "./DevicesDialog";
import { useDocument, type Step } from "./document";
import type { Button as Key } from "./generated/Button";
import type { DeviceInfo } from "./generated/DeviceInfo";
import { t } from "./i18n";
import { keyCorner, KeyFace, type KeyStatus } from "./KeyFace";
import { KeyInspector, type Run } from "./KeyInspector";
import {
  addButton,
  addPage,
  addProfile,
  changedButton,
  copyButtonToProfile,
  duplicateButton,
  findButton,
  firstSlot,
  groupButtonsIntoFolder,
  insertCopy,
  locateButton,
  moveButton,
  moveButtonToPage,
  moveProfile,
  neighbor,
  pagesAt,
  profileOf,
  removeButton,
  removeButtons,
  removePage,
  resizeGrid,
  updateButton,
  updateButtons,
  type Cell,
  type Direction,
  type Place,
  type Target,
} from "./model";
import { ProfileInspector } from "./ProfileInspector";
import { SettingsDialog, type ThemeChoice } from "./SettingsDialog";
import { Sidebar, type ActiveDrag } from "./Sidebar";
import { TopBar } from "./TopBar";
import { Alert, AlertAction, AlertTitle } from "./ui/alert";
import { Button } from "./ui/button";

declare global {
  interface Window {
    __osdNativeDrop?: (payload: { paths: string[]; x: number; y: number }) => void;
    ipc?: { postMessage: (message: string) => void };
  }
}

const THEME_STORAGE = "openstreamdeck.theme";
const ARROWS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

function readTheme(): ThemeChoice {
  const saved = localStorage.getItem(THEME_STORAGE);
  return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
}

function effectiveTheme(choice: ThemeChoice): "light" | "dark" {
  if (choice !== "system") return choice;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

function onDeck(target: EventTarget | null): boolean {
  return !(target instanceof HTMLElement) || target === document.body || target.closest("[data-deck]") !== null;
}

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

export function App() {
  const {
    config,
    previews,
    platform,
    activeProfileId,
    setActiveProfileId,
    canPostEvents,
    opensAtLogin,
    setOpensAtLogin,
    nativeWindow,
    canUndo,
    canRedo,
    error,
    setError,
    change,
    undo,
    redo,
  } = useDocument();

  const [placeState, setPlaceState] = useState<Place | null>(null);
  const [activePage, setActivePage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEmpty, setSelectedEmpty] = useState<Cell | null>(null);
  const [fresh, setFresh] = useState<{ id: string; pending?: Pending } | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [pressedStatus, setPressedStatus] = useState<Record<string, KeyStatus>>({});
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [devicesOpen, setDevicesOpen] = useState(launch.screen === "pair" || launch.screen === "devices");
  const [pairNow, setPairNow] = useState(launch.screen === "pair");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [mirrorLive, setMirrorLive] = useState(false);
  const [theme, setTheme] = useState<ThemeChoice>(readTheme);
  const [toast, setToast] = useState<string | null>(null);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag>(null);
  const [draggedKey, setDraggedKey] = useState<Key | null>(null);

  const clip = useRef<Key | null>(null);
  const [canPaste, setCanPaste] = useState(false);
  const pressTimers = useRef<Map<string, number>>(new Map());

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = theme;
    }
    localStorage.setItem(THEME_STORAGE, theme);
  }, [theme]);

  const refreshDevices = useCallback(() => {
    api.devices().then(setDevices, () => setDevices([]));
  }, []);

  useEffect(() => {
    refreshDevices();
    return subscribeEvents((event) => {
      if (event.type === "devices_changed") {
        refreshDevices();
      } else if (event.type === "active_profile_changed") {
        setActiveProfileId(event.profile_id);
      } else if (event.type === "button_pressed") {
        const { button_id, ok } = event;
        const prev = pressTimers.current.get(button_id);
        if (prev !== undefined) window.clearTimeout(prev);
        setPressedStatus((current) => ({ ...current, [button_id]: ok ? "ok" : "failed" }));
        const timer = window.setTimeout(() => {
          pressTimers.current.delete(button_id);
          setPressedStatus((current) => {
            if (!(button_id in current)) return current;
            const copy = { ...current };
            delete copy[button_id];
            return copy;
          });
        }, 900);
        pressTimers.current.set(button_id, timer);
      }
    });
  }, [refreshDevices, setActiveProfileId]);

  useEffect(() => {
    const onOpenPair = () => {
      setPairNow(true);
      setDevicesOpen(true);
    };
    window.addEventListener("osd:open-pair", onOpenPair);
    return () => window.removeEventListener("osd:open-pair", onOpenPair);
  }, []);

  let place: Place | null = placeState ?? (config ? { profileId: config.default_profile_id, folders: [] } : null);
  if (config && place && !pagesAt(config, place)) {
    place = profileOf(config, place.profileId)
      ? { ...place, folders: [] }
      : { profileId: config.default_profile_id, folders: [] };
  }
  const pages = useMemo(() => (config && place ? (pagesAt(config, place) ?? []) : []), [config, place]);
  const safePage = Math.min(activePage, Math.max(0, pages.length - 1));

  useEffect(() => {
    const targetId = mirrorLive && place ? place.profileId : null;
    void api.mirror(targetId).catch(() => undefined);
  }, [mirrorLive, place?.profileId]);

  useEffect(
    () => () => {
      void api.mirror(null).catch(() => undefined);
    },
    [],
  );

  const validSelected = useMemo(() => (config ? selectedIds.filter((id) => findButton(config, id) !== undefined) : []), [config, selectedIds]);
  const singleSelected = validSelected.length === 1 ? (validSelected[0] ?? null) : null;

  const notify = useCallback((message: string) => setToast(message), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const select = useCallback((id: string | null, multi = false) => {
    setFresh(null);
    setSelectedEmpty(null);
    if (id === null) {
      setSelectedIds([]);
      setRun(null);
      return;
    }
    if (multi) {
      setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
      setRun(null);
      return;
    }
    setSelectedIds([id]);
    setRun((last) => (last?.id === id ? last : null));
  }, []);

  const selectEmptyCell = useCallback((cell: Cell) => {
    setSelectedIds([]);
    setFresh(null);
    setRun(null);
    setSelectedEmpty(cell);
    setInspectorOpen(true);
  }, []);

  const reveal = useCallback(
    (id: string, where: Place, pageIndex?: number) => {
      setPlaceState(where);
      if (pageIndex !== undefined) setActivePage(pageIndex);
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

  const removeSelected = useCallback(() => {
    if (validSelected.length === 0) return;
    change((base) => removeButtons(base, validSelected));
    select(null);
  }, [validSelected, change, select]);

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

  const runKey = useCallback(async (id: string) => {
    setRun({ id, status: "running" });
    try {
      const outcome = await api.run(id);
      setRun({ id, status: "ok", output: outcome.output });
    } catch (failure) {
      setRun({ id, status: "failed", message: failure instanceof ApiError && failure.status === 422 ? failure.message : describe(failure) });
    }
  }, []);

  const travel = useCallback(
    (step: Step) => {
      if (!step) return;
      const changed = changedButton(step.before, step.after);
      const found = changed ? locateButton(step.after, changed) : undefined;
      if (found) return reveal(found.button.id, found.place, found.cell.page);
      const gone = changedButton(step.after, step.before);
      const was = gone ? locateButton(step.before, gone) : undefined;
      if (was) {
        setPlaceState(was.place);
        setActivePage(was.cell.page);
      }
      if (gone) select(null);
    },
    [reveal, select],
  );

  useEffect(() => {
    if (run?.status !== "ok" || run.output) return;
    const timer = window.setTimeout(() => setRun(null), 2500);
    return () => window.clearTimeout(timer);
  }, [run]);

  // Native Finder / Explorer file drop bridge
  useEffect(() => {
    window.__osdNativeDrop = ({ paths, x, y }) => {
      if (!config || !place || paths.length === 0) return;
      const targetEl = document.elementFromPoint(x, y);
      const keyEl = targetEl?.closest("[data-key]");
      const cellEl = targetEl?.closest("[data-slot-cell]");

      const makeOpenKey = (path: string) => ({
        title: appName(path) || fileName(path),
        action: { type: "open" as const, target: path },
        icon: isAppPath(path) ? ({ type: "app_icon" as const }) : undefined,
      });

      const firstPath = paths[0];
      if (!firstPath) return;

      if (keyEl && paths.length === 1) {
        const keyId = keyEl.getAttribute("data-key");
        if (keyId) {
          const init = makeOpenKey(firstPath);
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
          const init = makeOpenKey(path);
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

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const command = event.metaKey || event.ctrlKey;
      const letter = event.key.toLowerCase();

      if (command && event.key === ",") {
        event.preventDefault();
        setSettingsOpen((open) => !open);
        return;
      }
      if (command && event.altKey && letter === "i") {
        event.preventDefault();
        setInspectorOpen((open) => !open);
        return;
      }
      if (command && letter === "z") {
        event.preventDefault();
        travel(event.shiftKey ? redo() : undo());
        return;
      }
      if (command && singleSelected && letter === "r") {
        event.preventDefault();
        void runKey(singleSelected);
        return;
      }
      if (typing(event.target)) return;
      if (command && singleSelected && letter === "d") {
        event.preventDefault();
        duplicate(singleSelected);
        return;
      }
      if (command || event.altKey) return;

      const direction = ARROWS[event.key];
      if (direction && onDeck(event.target)) {
        const next = singleSelected && config ? neighbor(pages, config.grid, singleSelected, direction) : pages[safePage]?.buttons[0]?.id;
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

      if (event.key === "Enter" && singleSelected && onDeck(event.target) && config && place) {
        event.preventDefault();
        if (findButton(config, singleSelected)?.folder) {
          setPlaceState({ ...place, folders: [...place.folders, singleSelected] });
          setActivePage(0);
          select(null);
        } else {
          setInspectorOpen(true);
          window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>("[data-title-field]")?.focus());
        }
      } else if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        removeSelected();
      }
    };

    const onCopy = (event: ClipboardEvent, cut: boolean) => {
      if (typing(event.target) || !singleSelected || window.getSelection()?.toString()) return;
      const text = copyKey(singleSelected);
      if (!text) return;
      event.clipboardData?.setData("text/plain", text);
      event.preventDefault();
      if (cut) removeKey(singleSelected);
    };
    const copy = (event: ClipboardEvent) => onCopy(event, false);
    const cut = (event: ClipboardEvent) => onCopy(event, true);

    const onPaste = (event: ClipboardEvent) => {
      if (typing(event.target)) return;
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
                  change((base) => updateButton(base, singleSelected, (current) => ({ ...current, icon: { type: "image", path, fill: opaque } })));
                })
                .catch((failure: unknown) => setError(describe(failure)));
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
  }, [undo, redo, travel, validSelected, singleSelected, pages, safePage, config, place, select, removeKey, removeSelected, duplicate, runKey, copyKey, paste, change, setError]);

  const showProfile = useCallback(
    (profileId: string) => {
      setPlaceState({ profileId, folders: [] });
      setActivePage(0);
      select(null);
    },
    [select],
  );

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as
      | { dragKind: "profile"; profileId: string; index: number }
      | { dragKind: "key"; buttonId: string; button: Key }
      | undefined;
    if (!data) return;
    if (data.dragKind === "profile") {
      setActiveDrag({ kind: "profile", profileId: data.profileId, index: data.index });
      setDraggedKey(null);
    } else if (data.dragKind === "key") {
      setActiveDrag({ kind: "key", buttonId: data.buttonId });
      setDraggedKey(data.button);
    }
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const drag = active.data.current as
      | { dragKind: "profile"; profileId: string; index: number }
      | { dragKind: "key"; buttonId: string; button: Key }
      | undefined;
    const drop = over?.data.current as
      | { dropKind: "profile"; profileId: string; index: number }
      | { dropKind: "deck"; target: Target }
      | { dropKind: "page"; page: number }
      | undefined;

    setActiveDrag(null);
    setDraggedKey(null);
    if (!drag || !drop || !config || !place) return;

    if (drag.dragKind === "profile" && drop.dropKind === "profile") {
      const from = config.profiles.findIndex((item) => item.id === drag.profileId);
      if (from < 0) return;
      change((base) => moveProfile(base, drag.profileId, drop.index > from ? drop.index + 1 : drop.index));
      return;
    }

    if (drag.dragKind === "key") {
      if (drop.dropKind === "deck") {
        change((base) => moveButton(base, place, drag.buttonId, drop.target));
      } else if (drop.dropKind === "page") {
        change((base) => moveButtonToPage(base, place, drag.buttonId, drop.page));
        setActivePage(drop.page);
      } else if (drop.dropKind === "profile" && drop.profileId !== place.profileId) {
        const targetProfile = profileOf(config, drop.profileId);
        change((base) => copyButtonToProfile(base, drag.buttonId, drop.profileId)?.config ?? null);
        if (targetProfile) notify(t.copiedToProfile(targetProfile.name || t.newProfile));
      }
    }
  };

  const handleCreateAtEmpty = async (cell: Cell, choice: Choice) => {
    if (!place) return;
    try {
      const chosen: NewKey | null = typeof choice === "function" ? await choice() : choice;
      if (!chosen) return;
      let created = "";
      change((base) => {
        const result = addButton(base, place, cell, chosen.key);
        created = result?.id ?? "";
        return result?.config ?? null;
      });
      if (!created) return;
      select(created);
      setFresh(chosen.pending ? { id: created, pending: chosen.pending } : { id: created });
    } catch (failure) {
      setError(describe(failure));
    }
  };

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

  if (!config || !place) {
    return <main className="grid h-screen place-items-center bg-shell p-8">{banner && <div className="w-full max-w-md">{banner}</div>}</main>;
  }

  const profile = profileOf(config, place.profileId);
  const go = (folders: string[]) => {
    setPlaceState({ ...place, folders });
    setActivePage(0);
    select(null);
  };
  const trail = [profile?.name || t.newProfile, ...place.folders.map((id) => findButton(config, id)?.title || t.actions.folder)];
  const selectedButton = singleSelected ? findButton(config, singleSelected) : undefined;
  const canGroupSelected =
    validSelected.length >= 2 &&
    validSelected.every((id) => {
      const found = findButton(config, id);
      return found !== undefined && !found.folder;
    });

  const statuses: Record<string, KeyStatus> = { ...pressedStatus };
  if (run) statuses[run.id] = run.status;

  const currentEffectiveTheme = effectiveTheme(theme);

  return (
    <div className="flex h-screen overflow-hidden bg-shell p-2 gap-2">
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => {
          setActiveDrag(null);
          setDraggedKey(null);
        }}
      >
        {/* Full-Height Balanced Inset Sidebar */}
        <div
          className={cn(
            "h-full shrink-0 overflow-hidden transition-[width,opacity] duration-150",
            sidebarOpen ? "w-[200px] lg:w-[222px] opacity-100" : "pointer-events-none -ml-2 w-0 opacity-0",
          )}
        >
          {sidebarOpen && (
            <Sidebar
              config={config}
              current={place.profileId}
              activeProfileId={activeProfileId}
              devices={devices}
              canPostEvents={canPostEvents}
              platform={platform}
              nativeWindow={nativeWindow}
              activeDrag={activeDrag}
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
              onOpenDevices={(pair) => {
                setPairNow(pair);
                setDevicesOpen(true);
              }}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}
        </div>

        {/* Single Elevated Rounded Inset Workspace Sheet */}
        <div className="flex min-w-0 flex-1 overflow-hidden rounded-xl bg-canvas shadow-sheet">
          {/* Canvas Column: Borderless Floating Toolbar + Centered OLED Deck Pad */}
          <div className="@container/canvas flex min-w-0 flex-1 flex-col overflow-hidden">
            <TopBar
              trail={trail}
              profile={profile}
              grid={config.grid}
              nativeWindow={nativeWindow}
              sidebarOpen={sidebarOpen}
              inspectorOpen={inspectorOpen}
              mirrorLive={mirrorLive}
              canUndo={canUndo}
              canRedo={canRedo}
              theme={currentEffectiveTheme}
              change={change}
              onToggleSidebar={() => setSidebarOpen((open) => !open)}
              onToggleInspector={() => setInspectorOpen((open) => !open)}
              onToggleMirror={() => setMirrorLive((on) => !on)}
              onUndo={() => travel(undo())}
              onRedo={() => travel(redo())}
              onCycleTheme={() => setTheme(currentEffectiveTheme === "dark" ? "light" : "dark")}
              onTrail={(depth) => go(place.folders.slice(0, depth))}
              onGrid={(grid) => {
                let moved = 0;
                change((base) => {
                  const resized = resizeGrid(base, grid);
                  moved = resized.moved;
                  return resized.config;
                });
                return moved;
              }}
            />

            <main className="relative min-h-0 flex-1 overflow-auto">
              {banner && <div className="sticky top-0 z-10 px-6 pt-2">{banner}</div>}
              <Deck
                inFolder={place.folders.length > 0}
                pages={pages}
                activePage={safePage}
                grid={config.grid}
                previews={previews}
                statuses={statuses}
                platform={platform}
                selectedIds={validSelected}
                selectedEmpty={selectedEmpty}
                draggingKey={activeDrag?.kind === "key"}
                canPaste={canPaste}
                onSelect={select}
                onSelectEmpty={selectEmptyCell}
                onPageChange={(nextPage) => {
                  setActivePage(nextPage);
                  setSelectedEmpty(null);
                }}
                onOpen={(id) => go([...place.folders, id])}
                onBack={() => go(place.folders.slice(0, -1))}
                onRemove={removeKey}
                onDuplicate={duplicate}
                onCopy={copyToClipboard}
                onPaste={() => clip.current && paste(clip.current)}
                onRun={(id) => void runKey(id)}
                onAddPage={() => {
                  const nextIndex = pages.length;
                  change((base) => addPage(base, place));
                  setActivePage(nextIndex);
                  setSelectedEmpty(null);
                }}
                onRemovePage={(pageIndex) => {
                  change((base) => removePage(base, place, pageIndex));
                  setActivePage((prev) => Math.max(0, Math.min(prev, pages.length - 2)));
                  setSelectedEmpty(null);
                }}
              />
              {toast && (
                <div
                  role="status"
                  className="pointer-events-none fixed bottom-5 left-1/2 z-30 -translate-x-1/2 rounded-full border bg-popover px-3.5 py-1.5 text-sm font-medium text-popover-foreground shadow-popover"
                >
                  {toast}
                </div>
              )}
            </main>
          </div>

          {/* Full-Height Right Inspector separated by ONE crisp vertical hairline */}
          <aside
            className={cn(
              "min-h-0 shrink-0 overflow-hidden bg-background transition-[width,opacity] duration-150",
              inspectorOpen ? "w-[292px] lg:w-[318px] border-l opacity-100" : "pointer-events-none w-0 border-l-0 opacity-0",
            )}
            aria-label={selectedButton ? t.name : t.profileName}
          >
            {inspectorOpen &&
              (selectedButton ? (
                <KeyInspector
                  key={selectedButton.id}
                  button={selectedButton}
                  preview={previews[selectedButton.id]}
                  previews={previews}
                  platform={platform}
                  fresh={fresh?.id === selectedButton.id}
                  pending={fresh && fresh.id === selectedButton.id ? fresh.pending : undefined}
                  run={run && run.id === selectedButton.id ? run : undefined}
                  change={change}
                  onRun={() => void runKey(selectedButton.id)}
                  onOpenFolder={(id) => go([...place.folders, id])}
                  onCopy={(cut) => copyToClipboard(selectedButton.id, cut)}
                  onDuplicate={() => duplicate(selectedButton.id)}
                  onDelete={() => removeKey(selectedButton.id)}
                  onError={setError}
                />
              ) : validSelected.length > 1 ? (
                <BulkInspector
                  count={validSelected.length}
                  canGroup={canGroupSelected}
                  onColor={(background_color) => change((base) => updateButtons(base, validSelected, (current) => ({ ...current, background_color })))}
                  onGroup={() => {
                    let created = "";
                    change((base) => {
                      const grouped = groupButtonsIntoFolder(base, place, validSelected, t.newFolder);
                      created = grouped?.id ?? "";
                      return grouped?.config ?? null;
                    });
                    if (created) select(created);
                  }}
                  onDelete={removeSelected}
                  onClear={() => select(null)}
                />
              ) : selectedEmpty ? (
                <ActionPicker platform={platform} onChoose={(choice) => void handleCreateAtEmpty(selectedEmpty, choice)} />
              ) : (
                profile && (
                  <ProfileInspector
                    key={profile.id}
                    profile={profile}
                    isDefault={profile.id === config.default_profile_id}
                    canDelete={config.profiles.length > 1}
                    change={change}
                    onSelectProfile={showProfile}
                    onDeleted={() => setPlaceState(null)}
                  />
                )
              ))}
          </aside>
        </div>

        <DragOverlay dropAnimation={null}>
          {draggedKey && (
            <div className={cn("relative size-20 scale-105 shadow-[0_14px_30px_rgb(0_0_0/0.45)]", keyCorner)}>
              <KeyFace button={draggedKey} preview={previews[draggedKey.id]} previews={previews} />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <DevicesDialog
        open={devicesOpen}
        pairNow={pairNow}
        devices={devices}
        onRefresh={refreshDevices}
        onOpenChange={(open) => {
          setDevicesOpen(open);
          if (!open) setPairNow(false);
        }}
        onError={setError}
      />

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
        theme={theme}
        onTheme={setTheme}
        opensAtLogin={opensAtLogin}
        onOpensAtLogin={(enabled) => {
          setOpensAtLogin(enabled);
          void api
            .updateSettings({ opens_at_login: enabled })
            .then((settings) => setOpensAtLogin(settings.opens_at_login))
            .catch((failure: unknown) => setError(describe(failure)));
        }}
        canPostEvents={canPostEvents}
        onRequestPermission={() => void api.requestPermission().catch((failure: unknown) => setError(describe(failure)))}
        onImport={(imported) => {
          change(() => imported);
          setPlaceState(null);
          setActivePage(0);
          select(null);
        }}
        onError={setError}
      />
    </div>
  );
}
