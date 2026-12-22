import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  BroadcastIcon,
  CaretRightIcon,
  MoonIcon,
  PlusIcon,
  SidebarSimpleIcon,
  SunIcon,
  XIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { GridMenu } from "@/features/deck/GridMenu";
import type { ThemeChoice } from "@/features/dialogs/SettingsDialog";
import { AppIcon } from "@/features/pickers/AppIcon";
import type { Grid } from "@/generated/Grid";
import type { Platform } from "@/generated/Platform";
import type { Profile } from "@/generated/Profile";
import type { RunningApp } from "@/generated/RunningApp";
import { api } from "@/lib/api";
import { useInstalledApps } from "@/lib/apps";
import type { Change } from "@/lib/document";
import { t } from "@/lib/i18n";
import { updateProfile } from "@/lib/model";
import { shortcutBadge } from "@/lib/platform";
import { Button } from "@/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";

type AppChoice = { bundle_id: string; name: string; path?: string };

// Borderless floating 46px toolbar scoped cleanly to the Deck Canvas inside the Inset Sheet.
export function TopBar(props: {
  trail: string[];
  profile: Profile | undefined;
  grid: Grid;
  platform: Platform;
  nativeWindow: boolean;
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  mirrorLive: boolean;
  saving: boolean;
  canUndo: boolean;
  canRedo: boolean;
  theme: ThemeChoice;
  change: Change;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onToggleMirror: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCycleTheme: () => void;
  onTrail: (depth: number) => void;
  onGrid: (grid: Grid) => number;
}) {
  const { profile, change, platform } = props;
  const [running, setRunning] = useState<RunningApp[]>([]);
  const loadApps = useCallback(() => api.apps().then(setRunning, () => setRunning([])), []);
  useEffect(() => {
    void loadApps();
  }, [loadApps]);
  const installed = useInstalledApps();

  const known = useMemo(() => {
    const byBundle = new Map<string, AppChoice>();
    for (const app of running) byBundle.set(app.bundle_id, { bundle_id: app.bundle_id, name: app.name });
    for (const app of installed) {
      byBundle.set(app.bundle_id, {
        ...byBundle.get(app.bundle_id),
        bundle_id: app.bundle_id,
        name: byBundle.get(app.bundle_id)?.name ?? app.name,
        path: app.path,
      });
    }
    return byBundle;
  }, [running, installed]);

  const apps = profile?.auto_switch?.apps ?? [];
  const setApps = (next: string[]) => {
    if (!profile) return;
    change((config) => updateProfile(config, profile.id, (current) => ({ ...current, auto_switch: next.length ? { apps: next } : undefined })));
  };

  // Only macOS uses a transparent titlebar where the TopBar doubles as the native drag/zoom chrome.
  const macNativeChrome = props.nativeWindow && platform === "macos";
  // When the sidebar is collapsed on macOS, reserve space on the left for the native traffic lights.
  const clearTrafficLights = macNativeChrome && !props.sidebarOpen;

  const onDragMouseDown = (event: React.MouseEvent<HTMLElement>) => {
    if (!macNativeChrome || event.buttons !== 1) return;
    if ((event.target as Element).closest("button, input, a, [role='button']")) return;
    window.ipc?.postMessage("drag");
  };

  return (
    <header
      className={cn(
        "flex h-[46px] shrink-0 items-center justify-between gap-2 overflow-hidden px-3 select-none @[520px]/canvas:gap-3 @[520px]/canvas:px-3.5",
        clearTrafficLights && "pl-[74px] @[520px]/canvas:pl-[74px]",
      )}
      onMouseDown={onDragMouseDown}
      onDoubleClick={(event) => {
        if (!macNativeChrome) return;
        if ((event.target as Element).closest("button, input, a, [role='button']")) return;
        window.ipc?.postMessage("zoom");
      }}
    >
      {/* Left: Sidebar Toggle + Breadcrumb + Scalable Auto-Switch Chip */}
      <div className="flex min-w-0 items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-pressed={props.sidebarOpen}
          aria-label={t.toggleSidebar}
          title={`${t.toggleSidebar} (${shortcutBadge(platform, "sidebar")})`}
          onClick={props.onToggleSidebar}
        >
          <SidebarSimpleIcon />
        </Button>

        <nav aria-label={t.breadcrumb} className="flex min-w-12 items-center gap-1 text-base font-semibold tracking-[-0.01em]">
          {props.trail.map((name, depth) =>
            depth === props.trail.length - 1 ? (
              <span key={depth} aria-current="page" className="truncate px-0.5">
                {name}
              </span>
            ) : (
              <Fragment key={depth}>
                <button
                  type="button"
                  className="cursor-default truncate rounded-md px-1.5 py-0.5 font-medium text-muted-foreground transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45"
                  onClick={() => props.onTrail(depth)}
                >
                  {name}
                </button>
                <CaretRightIcon className="size-3 shrink-0 text-faint" aria-hidden="true" />
              </Fragment>
            ),
          )}
        </nav>

        {profile && (
          <AutoSwitchControl
            apps={apps}
            known={known}
            onOpen={loadApps}
            onAdd={(bundleId) => setApps([...apps, bundleId])}
            onRemove={(bundleId) => setApps(apps.filter((item) => item !== bundleId))}
          />
        )}

        {props.saving && (
          <span role="status" className="hidden text-xs text-faint @[620px]/canvas:inline">
            {t.saving}
          </span>
        )}
      </div>

      {/* Right: Live Mirror + Grid + Undo/Redo + Theme + Inspector Toggle */}
      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={props.mirrorLive}
          title={t.liveMirrorHelp}
          className={cn(props.mirrorLive && "bg-focus-soft text-focus hover:bg-focus-soft hover:text-focus")}
          onClick={props.onToggleMirror}
        >
          <BroadcastIcon weight={props.mirrorLive ? "fill" : "regular"} className="size-3.5" />
          <span className="hidden @[560px]/canvas:inline">{t.liveMirror}</span>
        </Button>

        <GridMenu grid={props.grid} onChange={props.onGrid} />

        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!props.canUndo}
          aria-label={t.undo}
          title={`${t.undo} (${shortcutBadge(platform, "undo")})`}
          className="hidden @[340px]/canvas:inline-flex"
          onClick={props.onUndo}
        >
          <ArrowCounterClockwiseIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!props.canRedo}
          aria-label={t.redo}
          title={`${t.redo} (${shortcutBadge(platform, "redo")})`}
          className="hidden @[340px]/canvas:inline-flex"
          onClick={props.onRedo}
        >
          <ArrowClockwiseIcon />
        </Button>

        <Button variant="ghost" size="icon-sm" aria-label={t.appearance} title={t.appearance} onClick={props.onCycleTheme}>
          {props.theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </Button>

        <Button
          variant="ghost"
          size="icon-sm"
          aria-pressed={props.inspectorOpen}
          aria-label={t.toggleInspector}
          title={`${t.toggleInspector} (${shortcutBadge(platform, "inspector")})`}
          onClick={props.onToggleInspector}
        >
          <SidebarSimpleIcon className="scale-x-[-1]" />
        </Button>
      </div>
    </header>
  );
}

// Collapses N attached apps cleanly into a single compact chip ("Xcode +2") + management popover.
function AutoSwitchControl({
  apps,
  known,
  onOpen,
  onAdd,
  onRemove,
}: {
  apps: string[];
  known: Map<string, AppChoice>;
  onOpen: () => void;
  onAdd: (bundleId: string) => void;
  onRemove: (bundleId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const first = apps[0];
  const firstInfo = first ? known.get(first) : undefined;
  const firstLabel = firstInfo?.name ?? first ?? "";
  const extra = Math.max(0, apps.length - 1);
  const available = [...known.values()].filter((app) => !apps.includes(app.bundle_id));

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) onOpen();
      }}
    >
      {first ? (
        <PopoverTrigger
          aria-label={`${t.autoSwitch}: ${firstLabel}${extra > 0 ? ` +${extra}` : ""}`}
          title={t.autoSwitchHelp}
          className="inline-flex h-6 shrink-0 cursor-default items-center gap-1.5 rounded-md border border-input bg-field px-1.5 text-sm font-medium text-foreground shadow-control transition-colors outline-none hover:border-input-hover focus-visible:ring-2 focus-visible:ring-focus/45 @[520px]/canvas:px-2"
        >
          {firstInfo?.path && <AppIcon path={firstInfo.path} className="size-3.5" />}
          <span className={cn("max-w-28 truncate", firstInfo?.path && "hidden @[520px]/canvas:inline")}>{firstLabel}</span>
          {extra > 0 && <span className="text-xs text-faint tabular-nums">+{extra}</span>}
        </PopoverTrigger>
      ) : (
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label={t.autoSwitch}
              title={t.autoSwitchHelp}
              className="shrink-0 text-muted-foreground hover:text-foreground"
            />
          }
        >
          <PlusIcon />
          <span className="hidden @[440px]/canvas:inline">{t.autoSwitch}</span>
        </PopoverTrigger>
      )}
      <PopoverContent side="bottom" align="start" className="w-64 p-2">
        <div className="grid gap-2">
          {apps.length > 0 && (
            <div className="grid gap-1 border-b pb-2">
              <span className="px-1 text-xs font-semibold text-faint">{t.autoSwitch}</span>
              {apps.map((bundleId) => {
                const info = known.get(bundleId);
                const label = info?.name ?? bundleId;
                return (
                  <div key={bundleId} className="flex h-7 items-center gap-2 rounded-md px-1.5 text-sm">
                    {info?.path ? <AppIcon path={info.path} className="size-4" /> : <span className="size-4 shrink-0" />}
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <button
                      type="button"
                      aria-label={t.removeApp(label)}
                      className="grid size-5 cursor-default place-items-center rounded-xs text-faint outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45"
                      onClick={() => onRemove(bundleId)}
                    >
                      <XIcon className="size-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <Command>
            <CommandInput placeholder={t.searchApps} autoFocus />
            <CommandList className="mt-1">
              <CommandEmpty>{t.noApps}</CommandEmpty>
              {available.map((app) => (
                <CommandItem key={app.bundle_id} value={app.name + " " + app.bundle_id} onSelect={() => onAdd(app.bundle_id)}>
                  {app.path ? <AppIcon path={app.path} /> : <span className="size-4 shrink-0" />}
                  <span className="truncate">{app.name}</span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </div>
      </PopoverContent>
    </Popover>
  );
}
