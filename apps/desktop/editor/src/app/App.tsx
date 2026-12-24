import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { InfoIcon, SquaresFourIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useClipboard } from "@/app/useClipboard";
import { useEditorEvents } from "@/app/useEditorEvents";
import { useEditorShortcuts } from "@/app/useEditorShortcuts";
import { useNativeDrop } from "@/app/useNativeDrop";
import { useTitlebarTheme } from "@/app/useTitlebarTheme";
import { Sidebar, type ActiveDrag } from "@/features/chrome/Sidebar";
import { TopBar } from "@/features/chrome/TopBar";
import { Deck } from "@/features/deck/Deck";
import { keyCorner, KeyFace, type KeyStatus } from "@/features/deck/KeyFace";
import { ActionPicker, type Choice, type NewKey, type Pending } from "@/features/inspector/ActionPicker";
import { BulkInspector } from "@/features/inspector/BulkInspector";
import { KeyInspector } from "@/features/inspector/KeyInspector";
import type { Run } from "@/features/inspector/ShellRunDrawer";
import { ProfileInspector } from "@/features/inspector/ProfileInspector";
import type { Button as Key } from "@/generated/Button";
import { api, ApiError, describe, launch } from "@/lib/api";
import { restore, type Backup } from "@/lib/backup";
import { accessibility, collide, toNextTarget, type Draggable } from "@/lib/dnd";
import { useDocument, type Step } from "@/lib/document";
import { faceOf } from "@/lib/face";
import { t } from "@/lib/i18n";
import {
  addButton,
  addPage,
  addProfile,
  changedButton,
  copyButtonToProfile,
  duplicateButtons,
  findButton,
  groupButtonsIntoFolder,
  locateButton,
  moveButton,
  moveButtonToPage,
  moveProfile,
  pagesAt,
  profileOf,
  removeButtons,
  removePage,
  resizeGrid,
  updateButtons,
  type Cell,
  type Place,
  type Target,
} from "@/lib/model";
import { Alert, AlertAction, AlertTitle } from "@/ui/alert";
import { Button } from "@/ui/button";

const DevicesDialog = lazy(() =>
  import("@/features/dialogs/DevicesDialog").then((mod) => ({ default: mod.DevicesDialog })),
);
const SettingsDialog = lazy(() =>
  import("@/features/dialogs/SettingsDialog").then((mod) => ({ default: mod.SettingsDialog })),
);

export function App() {
  const {
    config,
    previews,
    setPreviews,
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
    notice,
    setNotice,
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
  const [activeDrag, setActiveDrag] = useState<ActiveDrag>(null);
  const [draggedKey, setDraggedKey] = useState<Key | null>(null);
  const selectionAnchor = useRef<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
      coordinateGetter: toNextTarget,
    }),
  );

  useTitlebarTheme(nativeWindow);

  // Keys whose picture a backup did not bring. The computer may still hold it, which the next previews tell.
  const unrestored = useRef<string[]>([]);
  useEffect(() => {
    const lost = unrestored.current.filter((id) => !previews[id]?.image);
    unrestored.current = [];
    if (lost.length > 0) setNotice(t.picturesLost(lost.length));
  }, [previews, setNotice]);

  const openPairDialog = useCallback(() => {
    setPairNow(true);
    setDevicesOpen(true);
  }, []);

  const { devices, refreshDevices, pressedStatus } = useEditorEvents({
    canPostEvents,
    setActiveProfileId,
    setPreviews,
    setCanPostEvents,
    setOpensAtLogin,
    setAvailableUpdate,
    onOpenPair: openPairDialog,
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

  const notify = useCallback((message: string) => setToast(message), []);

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

  const removeKeys = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      change((base) => removeButtons(base, ids));
      select(null);
    },
    [change, select],
  );

  const removeSelected = useCallback(() => removeKeys(validSelected), [validSelected, removeKeys]);

  const duplicate = useCallback(
    (ids: string[]) => {
      const made = change((base) => duplicateButtons(base, ids));
      if (made) selectMany(made.ids);
    },
    [change, selectMany],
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

  const modalOpen = devicesOpen || settingsOpen;

  const { canPaste, copyToClipboard, pasteFromClip } = useClipboard({
    config,
    previews,
    place,
    safePage,
    selected: validSelected,
    selectedEmpty,
    modalOpen,
    change,
    selectMany,
    removeKeys,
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

  const handleDragStart = (event: DragStartEvent) => {
    const drag = event.active.data.current as Draggable | undefined;
    if (!drag || !config) return;
    if (drag.dragKind === "profile") {
      setActiveDrag({ kind: "profile", profileId: drag.profileId, index: drag.index, name: drag.name });
      setDraggedKey(null);
    } else {
      setActiveDrag({ kind: "key", buttonId: drag.buttonId });
      setDraggedKey(findButton(config, drag.buttonId) ?? null);
    }
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const drag = active.data.current as Draggable | undefined;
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
        if (change((base) => moveButtonToPage(base, place, drag.buttonId, drop.page))) {
          setActivePage(drop.page);
        } else if (drop.page !== safePage) {
          notify(t.pageFull);
        }
      } else if (drop.dropKind === "profile" && drop.profileId !== place.profileId) {
        const targetProfile = profileOf(config, drop.profileId);
        change((base) => copyButtonToProfile(base, drag.buttonId, drop.profileId));
        if (targetProfile) notify(t.copiedToProfile(targetProfile.name || t.newProfile));
      }
    }
  };

  const importBackup = async (backup: Backup) => {
    const { config: imported, lost } = await restore(backup, api.upload);
    if (!change(() => imported)) return;
    unrestored.current = lost;
    setPlaceState(null);
    setActivePage(0);
    select(null);
  };

  const handleCreateAtEmpty = async (cell: Cell, choice: Choice) => {
    if (!place) return;
    try {
      const chosen: NewKey | null = typeof choice === "function" ? await choice() : choice;
      if (!chosen) return;
      const made = change((base) => addButton(base, place, cell, chosen.key));
      if (!made) return;
      select(made.id);
      setFresh(chosen.pending ? { id: made.id, pending: chosen.pending } : { id: made.id });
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

  const info = notice && (
    <Alert>
      <InfoIcon weight="fill" />
      <AlertTitle>{notice}</AlertTitle>
      <AlertAction>
        <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>
          {t.dismiss}
        </Button>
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
  const go = (folders: string[]) => {
    setPlaceState({ ...place, folders });
    setActivePage(0);
    select(null);
  };
  const folderName = (id: string) => {
    const folder = findButton(config, id);
    return (folder && faceOf(folder, previews[id]).title) || t.actions.folder;
  };
  const trail = [profile?.name || t.newProfile, ...place.folders.map(folderName)];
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
    <div className="flex h-screen gap-2 overflow-hidden bg-shell p-2">
      <DndContext
        sensors={sensors}
        collisionDetection={collide}
        accessibility={accessibility}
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
                const made = change((base) => addProfile(base, t.newProfile));
                if (made) showProfile(made.id);
              }}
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
              grid={config.grid}
              platform={platform}
              nativeWindow={nativeWindow}
              sidebarOpen={sidebarOpen}
              inspectorOpen={inspectorOpen}
              mirrorLive={mirrorLive}
              saving={saving}
              canUndo={canUndo}
              canRedo={canRedo}
              change={change}
              onToggleSidebar={() => setSidebarOpen((open) => !open)}
              onToggleInspector={() => setInspectorOpen((open) => !open)}
              onToggleMirror={() => setMirrorLive((on) => !on)}
              onUndo={() => travel(undo())}
              onRedo={() => travel(redo())}
              onTrail={(depth) => go(place.folders.slice(0, depth))}
              onGrid={(grid) => change((base) => resizeGrid(base, grid))?.moved ?? 0}
            />

            <main className="relative min-h-0 flex-1 overflow-auto">
              {(banner || info) && (
                <div className="sticky top-0 z-10 grid gap-2 px-6 pt-2">
                  {banner}
                  {info}
                </div>
              )}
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
                onOpen={openFolder}
                onBack={() => go(place.folders.slice(0, -1))}
                onRemove={removeKeys}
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
                  onCopy={(cut) => copyToClipboard([selectedButton.id], cut)}
                  onDuplicate={() => duplicate([selectedButton.id])}
                  onDelete={() => removeKeys([selectedButton.id])}
                  onError={setError}
                />
              ) : validSelected.length > 1 ? (
                <BulkInspector
                  count={validSelected.length}
                  platform={platform}
                  sharedColor={sharedColor}
                  canGroup={canGroupSelected}
                  onColor={(background_color) =>
                    change((base) => updateButtons(base, validSelected, (current) => ({ ...current, background_color })))
                  }
                  onGroup={() => {
                    const grouped = change((base) => groupButtonsIntoFolder(base, place, validSelected));
                    if (grouped) select(grouped.id);
                  }}
                  onDuplicate={() => duplicate(validSelected)}
                  onCopy={(cut) => copyToClipboard(validSelected, cut)}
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
            platform={platform}
            devices={devices}
            onRefresh={refreshDevices}
            onOpenChange={(open) => {
              setDevicesOpen(open);
              if (!open) setPairNow(false);
            }}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            platform={platform}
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
            onExported={() => setNotice(t.exported)}
            onImport={(backup) => void importBackup(backup)}
            onError={setError}
          />
        </Suspense>
      )}
    </div>
  );
}
