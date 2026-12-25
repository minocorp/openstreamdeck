import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SquaresFourIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useClipboard } from "@/app/useClipboard";
import { useEditorEvents } from "@/app/useEditorEvents";
import { useEditorShortcuts } from "@/app/useEditorShortcuts";
import { useNativeDrop } from "@/app/useNativeDrop";
import { useTheme } from "@/app/useTheme";
import { Sidebar, type ActiveDrag } from "@/features/chrome/Sidebar";
import { TopBar } from "@/features/chrome/TopBar";
import { Deck } from "@/features/deck/Deck";
import { keyCorner, KeyFace, type KeyStatus } from "@/features/deck/KeyFace";
import { ActionPicker, type Choice, type NewKey, type Pending } from "@/features/inspector/ActionPicker";
import { BulkInspector } from "@/features/inspector/BulkInspector";
import { KeyInspector, type Run } from "@/features/inspector/KeyInspector";
import { ProfileInspector } from "@/features/inspector/ProfileInspector";
import type { BuiltinPreset } from "@/generated/BuiltinPreset";
import type { Button as Key } from "@/generated/Button";
import type { ImportPreview } from "@/generated/ImportPreview";
import { api, ApiError, describe, launch, saveTextFile } from "@/lib/api";
import { useInstalledApps } from "@/lib/apps";
import { useDocument, type Step } from "@/lib/document";
import { t } from "@/lib/i18n";
import {
  addButton,
  addPage,
  addProfile,
  changedButton,
  copyButtonToProfile,
  duplicateButton,
  findButton,
  groupButtonsIntoFolder,
  locateButton,
  mergeProfile,
  moveButton,
  moveButtonToPage,
  moveProfile,
  pagesAt,
  profileGrid,
  profileOf,
  removeButton,
  removeButtons,
  removePage,
  resizeProfileGrid,
  updateButtons,
  type Cell,
  type Place,
  type Target,
} from "@/lib/model";
import { presetProfile, presetTitle, useRankedPresets } from "@/lib/presets";
import { Alert, AlertAction, AlertTitle } from "@/ui/alert";
import { Button } from "@/ui/button";

const DevicesDialog = lazy(() =>
  import("@/features/dialogs/DevicesDialog").then((mod) => ({ default: mod.DevicesDialog })),
);
const SettingsDialog = lazy(() =>
  import("@/features/dialogs/SettingsDialog").then((mod) => ({ default: mod.SettingsDialog })),
);
const ImportDialog = lazy(() =>
  import("@/features/dialogs/ImportDialog").then((mod) => ({ default: mod.ImportDialog })),
);

export function App() {
  const {
    config,
    previews,
    platform,
    activeProfileId,
    setActiveProfileId,
    canPostEvents,
    setCanPostEvents,
    opensAtLogin,
    setOpensAtLogin,
    nativeWindow,
    availableUpdate,
    setAvailableUpdate,
    loading,
    saving,
    saveFailed,
    canUndo,
    canRedo,
    error,
    setError,
    change,
    undo,
    redo,
    reload,
    retrySave,
  } = useDocument();

  const [placeState, setPlaceState] = useState<Place | null>(null);
  const [activePage, setActivePage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEmpty, setSelectedEmpty] = useState<Cell | null>(null);
  const [fresh, setFresh] = useState<{ id: string; pending?: Pending } | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [devicesOpen, setDevicesOpen] = useState(launch.screen === "pair" || launch.screen === "devices");
  const [pairNow, setPairNow] = useState(launch.screen === "pair");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [mirrorLive, setMirrorLive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [importQueue, setImportQueue] = useState<ImportPreview[]>([]);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag>(null);
  const [draggedKey, setDraggedKey] = useState<Key | null>(null);
  const selectionAnchor = useRef<string | null>(null);
  const installedApps = useInstalledApps();
  const rankedPresets = useRankedPresets(installedApps, platform);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] } }),
  );

  const { theme, setTheme, resolvedTheme, cycleTheme } = useTheme(nativeWindow);

  const openPairDialog = useCallback(() => {
    setPairNow(true);
    setDevicesOpen(true);
  }, []);

  const notify = useCallback((message: string) => setToast(message), []);

  const drainPendingImports = useCallback(() => {
    void api
      .pendingImports()
      .then((list) => {
        if (list.length > 0) setImportQueue((prev) => [...prev, ...list]);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    drainPendingImports();
  }, [drainPendingImports]);

  const { devices, refreshDevices, pressedStatus } = useEditorEvents({
    canPostEvents,
    setActiveProfileId,
    setCanPostEvents,
    setOpensAtLogin,
    setAvailableUpdate,
    onOpenPair: openPairDialog,
    onImportPending: drainPendingImports,
    onNotice: notify,
  });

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

  const validSelected = useMemo(
    () => (config ? selectedIds.filter((id) => findButton(config, id) !== undefined) : []),
    [config, selectedIds],
  );
  const singleSelected = validSelected.length === 1 ? (validSelected[0] ?? null) : null;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const select = useCallback(
    (id: string | null, mode: "single" | "toggle" | "range" = "single") => {
      setFresh(null);
      setSelectedEmpty(null);
      if (id === null) {
        selectionAnchor.current = null;
        setSelectedIds([]);
        setRun(null);
        return;
      }
      if (mode === "range") {
        const currentButtons = [...(pages[safePage]?.buttons ?? [])].sort((a, b) => a.slot - b.slot);
        const anchorId = selectionAnchor.current ?? validSelected.at(-1) ?? null;
        const anchorIndex = anchorId ? currentButtons.findIndex((button) => button.id === anchorId) : -1;
        const targetIndex = currentButtons.findIndex((button) => button.id === id);
        if (anchorIndex >= 0 && targetIndex >= 0) {
          const [start, end] = anchorIndex <= targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
          setSelectedIds(currentButtons.slice(start, end + 1).map((button) => button.id));
          setRun(null);
          return;
        }
      }
      if (mode === "toggle") {
        selectionAnchor.current = id;
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
        setRun(null);
        return;
      }
      selectionAnchor.current = id;
      setSelectedIds([id]);
      setRun((last) => (last?.id === id ? last : null));
    },
    [pages, safePage, validSelected],
  );

  const selectMany = useCallback((ids: string[]) => {
    setFresh(null);
    setSelectedEmpty(null);
    setRun(null);
    selectionAnchor.current = ids[0] ?? null;
    setSelectedIds(ids);
  }, []);

  const selectEmptyCell = useCallback((cell: Cell) => {
    selectionAnchor.current = null;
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

  const runKey = useCallback(async (id: string) => {
    setRun({ id, status: "running" });
    try {
      const outcome = await api.run(id);
      setRun({ id, status: "ok", output: outcome.output });
    } catch (failure) {
      setRun({
        id,
        status: "failed",
        message: failure instanceof ApiError && failure.status === 422 ? failure.message : describe(failure),
      });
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

  const activeImport = importQueue[0] ?? null;
  const modalOpen = devicesOpen || settingsOpen || activeImport !== null;

  const { canPaste, copyToClipboard, pasteFromClip } = useClipboard({
    config,
    place,
    safePage,
    singleSelected,
    selectedEmpty,
    modalOpen,
    change,
    select,
    removeKey,
    onError: setError,
  });

  useNativeDrop({ config, place, safePage, change, select });

  const openFolder = useCallback(
    (id: string) => {
      if (!place) return;
      setPlaceState({ ...place, folders: [...place.folders, id] });
      setActivePage(0);
      select(null);
    },
    [place, select],
  );

  useEditorShortcuts({
    config,
    place,
    pages,
    safePage,
    platform,
    modalOpen,
    dragging: activeDrag !== null,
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
    onToggleSettings: () => setSettingsOpen((open) => !open),
    onToggleSidebar: () => setSidebarOpen((open) => !open),
    onToggleInspector: () => setInspectorOpen((open) => !open),
    onFocusTitle: () => {
      setInspectorOpen(true);
      window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>("[data-title-field]")?.focus());
    },
  });

  const showProfile = useCallback(
    (profileId: string) => {
      setPlaceState({ profileId, folders: [] });
      setActivePage(0);
      select(null);
    },
    [select],
  );

  const handleImportFile = useCallback(
    async (file: File) => {
      try {
        const preview = await api.parseImportBytes(file);
        setImportQueue((prev) => [...prev, preview]);
      } catch (failure) {
        setError(describe(failure));
      }
    },
    [setError],
  );

  const handleImportText = useCallback(
    async (text: string) => {
      try {
        const preview = await api.parseImportText(text);
        setImportQueue((prev) => [...prev, preview]);
      } catch (failure) {
        setError(describe(failure));
      }
    },
    [setError],
  );

  const handleExportProfile = useCallback(
    async (profileId: string) => {
      try {
        const exported = await api.exportProfile(profileId, true);
        const slug =
          (exported.profile.name || "profile")
            .toLowerCase()
            .replace(/[^a-z0-9가-힣_-]+/g, "-")
            .replace(/^-+|-+$/g, "") || "profile";
        const saved = await saveTextFile(`${slug}.osdprofile`, "osdprofile", JSON.stringify(exported, null, 2) + "\n");
        if (saved) notify(t.profileExported);
      } catch (failure) {
        setError(describe(failure));
      }
    },
    [notify, setError],
  );

  const handleCopyShareLink = useCallback(
    async (profileId: string) => {
      try {
        const result = await api.shareProfileLink(profileId);
        await navigator.clipboard?.writeText(result.url);
        const stripped = result.stripped_shell + result.stripped_local_open;
        if (stripped > 0) {
          notify(t.shareLinkPrivacyNote(stripped));
        } else if (result.stripped_images > 0) {
          notify(t.shareLinkImageNote);
        } else {
          notify(t.shareLinkCopied);
        }
      } catch (failure) {
        setError(describe(failure));
      }
    },
    [notify, setError],
  );

  const handleAddPreset = useCallback(
    (preset: BuiltinPreset, replaceProfileId?: string) => {
      let created = "";
      change((base) => {
        const result = mergeProfile(base, presetProfile(preset), replaceProfileId ? { replaceProfileId } : undefined);
        created = result.id;
        return result.config;
      });
      if (created) showProfile(created);
      notify(t.presetAdded(presetTitle(preset)));
    },
    [change, showProfile, notify],
  );

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as
      | { dragKind: "profile"; profileId: string; index: number; name: string }
      | { dragKind: "key"; buttonId: string; button: Key }
      | undefined;
    if (!data) return;
    if (data.dragKind === "profile") {
      setActiveDrag({ kind: "profile", profileId: data.profileId, index: data.index, name: data.name });
      setDraggedKey(null);
    } else if (data.dragKind === "key") {
      setActiveDrag({ kind: "key", buttonId: data.buttonId });
      setDraggedKey(data.button);
    }
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const drag = active.data.current as
      | { dragKind: "profile"; profileId: string; index: number; name: string }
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
        let moved = false;
        change((base) => {
          const next = moveButtonToPage(base, place, drag.buttonId, drop.page);
          moved = next !== null;
          return next;
        });
        if (moved) {
          setActivePage(drop.page);
        } else {
          notify(t.pageFull);
        }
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
        <div className="flex items-center gap-1">
          {(saveFailed || !config) && (
            <Button size="sm" variant="ghost" onClick={config ? retrySave : reload}>
              {t.retry}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setError(null)}>
            {t.dismiss}
          </Button>
        </div>
      </AlertAction>
    </Alert>
  );

  if (!config || !place) {
    return (
      <main className="grid h-screen place-items-center bg-shell p-8">
        {banner ? (
          <div className="w-full max-w-md">{banner}</div>
        ) : (
          loading && (
            <div className="grid justify-items-center gap-3" role="status" aria-label={t.loading}>
              <div className="grid grid-cols-5 gap-2 rounded-deck bg-deck/75 p-4 opacity-55">
                {Array.from({ length: 15 }, (_, index) => (
                  <div key={index} className={cn("size-11 animate-pulse bg-key-empty", keyCorner)} />
                ))}
              </div>
              <span className="text-xs text-faint">{t.loading}</span>
            </div>
          )
        )}
      </main>
    );
  }

  const profile = profileOf(config, place.profileId);
  const currentGrid = profileGrid(config, place.profileId);
  const isBlankStarterState =
    place.folders.length === 0 &&
    config.profiles.length === 1 &&
    profile !== undefined &&
    profile.pages.every((page) => page.buttons.length === 0);
  const go = (folders: string[]) => {
    setPlaceState({ ...place, folders });
    setActivePage(0);
    select(null);
  };
  const trail = [profile?.name || t.newProfile, ...place.folders.map((id) => findButton(config, id)?.title || t.actions.folder)];
  const selectedButton = singleSelected ? findButton(config, singleSelected) : undefined;
  const selectedButtons = validSelected
    .map((id) => findButton(config, id))
    .filter((button): button is Key => button !== undefined);
  const canGroupSelected = selectedButtons.length >= 2 && selectedButtons.every((button) => !button.folder);

  const firstColor = selectedButtons[0]?.background_color;
  const sharedColor = {
    mixed: selectedButtons.some((button) => button.background_color !== firstColor),
    value: selectedButtons.every((button) => button.background_color === firstColor) ? firstColor : undefined,
  };

  const statuses: Record<string, KeyStatus> = { ...pressedStatus };
  if (run) statuses[run.id] = run.status;

  return (
    <div
      className="flex h-screen gap-2 overflow-hidden bg-shell p-2"
      onDragOver={(event) => {
        if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        const file = event.dataTransfer?.files?.[0];
        if (!file) return;
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".osdprofile") || lower.endsWith(".streamdeckprofile") || lower.endsWith(".json")) {
          event.preventDefault();
          void handleImportFile(file);
        }
      }}
    >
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
            sidebarOpen ? "w-[200px] opacity-100 lg:w-[222px]" : "pointer-events-none -ml-2 w-0 opacity-0",
          )}
        >
          {sidebarOpen && (
            <Sidebar
              config={config}
              current={place.profileId}
              activeProfileId={activeProfileId}
              devices={devices}
              canPostEvents={canPostEvents}
              availableUpdate={availableUpdate}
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
              onAddPreset={(preset) => handleAddPreset(preset)}
              onImportFile={(file) => void handleImportFile(file)}
              onImportText={(text) => void handleImportText(text)}
              onExportProfile={(id) => void handleExportProfile(id)}
              onCopyShareLink={(id) => void handleCopyShareLink(id)}
              onOpenDevices={(pair) => {
                setPairNow(pair);
                setDevicesOpen(true);
              }}
              onOpenSettings={() => setSettingsOpen(true)}
              onTriggerUpdate={() => {
                void api.checkForUpdates().catch((failure: unknown) => setError(describe(failure)));
              }}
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
              grid={currentGrid}
              platform={platform}
              nativeWindow={nativeWindow}
              sidebarOpen={sidebarOpen}
              inspectorOpen={inspectorOpen}
              mirrorLive={mirrorLive}
              saving={saving}
              canUndo={canUndo}
              canRedo={canRedo}
              theme={resolvedTheme}
              change={change}
              onToggleSidebar={() => setSidebarOpen((open) => !open)}
              onToggleInspector={() => setInspectorOpen((open) => !open)}
              onToggleMirror={() => setMirrorLive((on) => !on)}
              onUndo={() => travel(undo())}
              onRedo={() => travel(redo())}
              onCycleTheme={cycleTheme}
              onTrail={(depth) => go(place.folders.slice(0, depth))}
              onGrid={(grid) => {
                let moved = 0;
                change((base) => {
                  const resized = resizeProfileGrid(base, place.profileId, grid);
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
                grid={currentGrid}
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
                onOpen={openFolder}
                onBack={() => go(place.folders.slice(0, -1))}
                onRemove={removeKey}
                onDuplicate={duplicate}
                onCopy={copyToClipboard}
                onPaste={pasteFromClip}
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
                starterPresets={isBlankStarterState ? rankedPresets : undefined}
                onApplyStarter={isBlankStarterState ? (preset) => handleAddPreset(preset, place.profileId) : undefined}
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
              inspectorOpen ? "w-[292px] border-l opacity-100 lg:w-[318px]" : "pointer-events-none w-0 border-l-0 opacity-0",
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
                  onOpenFolder={openFolder}
                  onCopy={(cut) => copyToClipboard(selectedButton.id, cut)}
                  onDuplicate={() => duplicate(selectedButton.id)}
                  onDelete={() => removeKey(selectedButton.id)}
                  onError={setError}
                />
              ) : validSelected.length > 1 ? (
                <BulkInspector
                  count={validSelected.length}
                  sharedColor={sharedColor}
                  canGroup={canGroupSelected}
                  onColor={(background_color) =>
                    change((base) => updateButtons(base, validSelected, (current) => ({ ...current, background_color })))
                  }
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
                <ActionPicker
                  platform={platform}
                  onChoose={(choice) => void handleCreateAtEmpty(selectedEmpty, choice)}
                  onCancel={() => setSelectedEmpty(null)}
                />
              ) : (
                profile && (
                  <ProfileInspector
                    key={profile.id}
                    profile={profile}
                    isDefault={profile.id === config.default_profile_id}
                    canDelete={config.profiles.length > 1}
                    change={change}
                    onSelectProfile={showProfile}
                    onExportProfile={(id) => void handleExportProfile(id)}
                    onCopyShareLink={(id) => void handleCopyShareLink(id)}
                    onDeleted={() => setPlaceState(null)}
                  />
                )
              ))}
          </aside>
        </div>

        <DragOverlay dropAnimation={null}>
          {draggedKey ? (
            <div className={cn("relative size-20 scale-105 shadow-[0_14px_30px_rgb(0_0_0/0.45)]", keyCorner)}>
              <KeyFace button={draggedKey} preview={previews[draggedKey.id]} previews={previews} />
            </div>
          ) : activeDrag?.kind === "profile" ? (
            <div className="flex h-[31px] max-w-48 items-center gap-2 rounded-[7px] border bg-popover px-2.5 text-base font-medium text-popover-foreground shadow-popover">
              <SquaresFourIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{activeDrag.name}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {devicesOpen && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            config={config}
            platform={platform}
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
            onImportFile={(file) => void handleImportFile(file)}
            onError={setError}
          />
        </Suspense>
      )}

      {activeImport && (
        <Suspense fallback={null}>
          <ImportDialog
            preview={activeImport}
            platform={platform}
            onCancel={(id) => setImportQueue((prev) => prev.filter((item) => item.import_id !== id))}
            onImportProfile={(incoming) => {
              let created = "";
              change((base) => {
                const merged = mergeProfile(base, incoming);
                created = merged.id;
                return merged.config;
              });
              setImportQueue((prev) => prev.slice(1));
              if (created) showProfile(created);
              notify(t.profileImported(incoming.name || t.newProfile));
            }}
            onImportBackup={(imported) => {
              change(() => imported);
              setImportQueue((prev) => prev.slice(1));
              setPlaceState(null);
              setActivePage(0);
              select(null);
              notify(t.done);
            }}
            onError={setError}
          />
        </Suspense>
      )}
    </div>
  );
}
