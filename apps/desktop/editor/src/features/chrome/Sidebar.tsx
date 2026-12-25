import { useDraggable, useDroppable } from "@dnd-kit/core";
import { ArrowCircleUpIcon, ClipboardTextIcon, GearSixIcon, PlusIcon, SquaresFourIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { useEffect, useMemo, useRef, useState } from "react";
import { DeckMark } from "@/features/chrome/DeckMark";
import { Dot, Hint } from "@/features/inspector/Inspector";
import { AppIcon } from "@/features/pickers/AppIcon";
import type { BuiltinPreset } from "@/generated/BuiltinPreset";
import type { Config } from "@/generated/Config";
import type { DeviceInfo } from "@/generated/DeviceInfo";
import type { Platform } from "@/generated/Platform";
import type { Profile } from "@/generated/Profile";
import { useInstalledApps } from "@/lib/apps";
import type { Change } from "@/lib/document";
import { t } from "@/lib/i18n";
import { duplicateProfile, removeProfile, updateProfile } from "@/lib/model";
import { shortcutBadge } from "@/lib/platform";
import { presetTitle, useRankedPresets } from "@/lib/presets";
import { Button } from "@/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/ui/context-menu";
import { fieldClass, Input } from "@/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";

const rowClass =
  "relative flex h-[31px] w-full cursor-default items-center gap-2 rounded-[7px] px-2 text-left text-base text-muted-foreground transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45";
const currentClass = "bg-accent font-medium text-foreground hover:bg-accent";
const beforeLine = "before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded-full before:bg-focus";
const afterLine = "after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-focus";

export type ActiveDrag =
  | { kind: "profile"; profileId: string; index: number; name: string }
  | { kind: "key"; buttonId: string }
  | null;

export function Sidebar(props: {
  config: Config;
  current: string;
  activeProfileId: string;
  devices: DeviceInfo[];
  canPostEvents: boolean;
  availableUpdate: string | null;
  platform: Platform;
  nativeWindow: boolean;
  activeDrag: ActiveDrag;
  change: Change;
  onProfile: (id: string) => void;
  onAddProfile: () => void;
  onAddPreset: (preset: BuiltinPreset) => void;
  onImportFile: (file: File) => void;
  onImportText: (text: string) => void;
  onExportProfile: (id: string) => void;
  onCopyShareLink: (id: string) => void;
  onOpenDevices: (pairNow: boolean) => void;
  onOpenSettings: () => void;
  onTriggerUpdate: () => void;
}) {
  const { config, change, devices, activeDrag } = props;
  const apps = useInstalledApps();
  const rankedPresets = useRankedPresets(apps, props.platform);
  const paths = useMemo(() => new Map(apps.map((app) => [app.bundle_id, app.path])), [apps]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<Profile | null>(null);
  const [filter, setFilter] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showFilter = config.profiles.length >= 8;
  // Clear filter when the profile count drops below the threshold so remaining profiles are never hidden.
  useEffect(() => {
    if (!showFilter && filter !== "") setFilter("");
  }, [showFilter, filter]);

  const rename = (id: string, name: string) => change((base) => updateProfile(base, id, (profile) => ({ ...profile, name })), "profile:" + id);

  const connectedDevices = devices.filter((device) => device.connected);
  const primaryDevice = connectedDevices[0] ?? devices[0];
  const anyConnected = connectedDevices.length > 0;
  const extraCount = Math.max(0, devices.length - 1);

  const needle = showFilter ? filter.trim().toLowerCase() : "";
  const visibleProfiles = useMemo(
    () =>
      config.profiles
        .map((profile, index) => ({ profile, index }))
        .filter(({ profile }) => !needle || (profile.name || t.newProfile).toLowerCase().includes(needle)),
    [config.profiles, needle],
  );

  const macNativeTop = props.nativeWindow && props.platform === "macos";

  return (
    <aside className={cn("flex h-full min-h-0 flex-col bg-shell px-1 pt-0.5 pb-0.5 select-none", macNativeTop && "pt-7")}>
      {/* Compact Grounded Brand Anchor (also native macOS window drag region) */}
      <div
        className="mb-2 flex h-9 shrink-0 items-center gap-2 px-2"
        onMouseDown={(event) => {
          if (macNativeTop && event.buttons === 1) window.ipc?.postMessage("drag");
        }}
        onDoubleClick={() => {
          if (macNativeTop) window.ipc?.postMessage("zoom");
        }}
      >
        <DeckMark className="size-4.5" />
        <span className="truncate text-base font-semibold tracking-[-0.012em] text-foreground">OpenStreamDeck</span>
      </div>

      {/* Profiles Header */}
      <div className="mb-0.5 flex h-6.5 shrink-0 items-center justify-between pr-1 pl-2">
        <h2 className="text-xs font-semibold text-faint">{t.profiles}</h2>
        <Popover
          open={addOpen}
          onOpenChange={(open) => {
            setAddOpen(open);
            if (!open) {
              setPasteMode(false);
              setPasteText("");
            }
          }}
        >
          <PopoverTrigger
            render={<Button variant="ghost" size="icon-sm" aria-label={t.addProfile} title={t.addProfile} />}
          >
            <PlusIcon />
          </PopoverTrigger>
          <PopoverContent side="bottom" align="start" className="grid w-60 gap-1.5 p-2">
            <button
              type="button"
              className="flex h-8 w-full cursor-default items-center gap-2 rounded-md px-2 text-left text-sm font-medium text-foreground transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45"
              onClick={() => {
                setAddOpen(false);
                props.onAddProfile();
              }}
            >
              <PlusIcon className="size-3.5 text-muted-foreground" />
              <span>{t.blankProfile}</span>
            </button>

            {rankedPresets.length > 0 && (
              <div className="grid gap-0.5 border-t pt-1.5">
                <span className="px-2 py-0.5 text-[11px] font-semibold text-faint">{t.starterProfiles}</span>
                <div className="grid max-h-48 gap-0.5 overflow-y-auto">
                  {rankedPresets.map(({ preset, installed }) => (
                    <button
                      key={preset.slug}
                      type="button"
                      className="flex h-7.5 w-full cursor-default items-center justify-between gap-2 rounded-md px-2 text-left text-sm text-foreground transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45"
                      onClick={() => {
                        setAddOpen(false);
                        props.onAddPreset(preset);
                      }}
                    >
                      <span className="truncate">{presetTitle(preset)}</span>
                      <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-faint tabular-nums">
                        {installed && <span className="size-1.5 rounded-full bg-focus" title={t.installedBadge} />}
                        {preset.grid.columns}×{preset.grid.rows}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-1 border-t pt-1.5">
              <button
                type="button"
                className="flex h-8 w-full cursor-default items-center gap-2 rounded-md px-2 text-left text-sm text-foreground transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45"
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadSimpleIcon className="size-3.5 text-muted-foreground" />
                <span>{t.importProfile}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".osdprofile,.streamDeckProfile,application/json,.json"
                className="sr-only"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) {
                    setAddOpen(false);
                    props.onImportFile(file);
                  }
                }}
              />

              {pasteMode ? (
                <form
                  className="grid gap-1.5 px-1 pt-0.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!pasteText.trim()) return;
                    setAddOpen(false);
                    props.onImportText(pasteText.trim());
                  }}
                >
                  <Input
                    autoFocus
                    className="h-7 text-xs"
                    placeholder={t.pasteLinkPlaceholder}
                    value={pasteText}
                    onChange={(event) => setPasteText(event.target.value)}
                  />
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setPasteMode(false)}>
                      {t.cancel}
                    </Button>
                    <Button size="sm" variant="primary" type="submit" disabled={!pasteText.trim()}>
                      {t.importConfirm}
                    </Button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="flex h-8 w-full cursor-default items-center gap-2 rounded-md px-2 text-left text-sm text-foreground transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45"
                  onClick={() => setPasteMode(true)}
                >
                  <ClipboardTextIcon className="size-3.5 text-muted-foreground" />
                  <span>{t.pasteLinkOrJson}</span>
                </button>
              )}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Progressive Disclosure Filter (only appears at 8+ profiles) */}
      {showFilter && (
        <div className="px-1 pb-2">
          <Input
            type="search"
            className="h-7 text-sm"
            placeholder={t.filterProfiles}
            aria-label={t.filterProfiles}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </div>
      )}

      {/* Independent Scrollable Profiles Region */}
      <ContextMenu>
        <ContextMenuTrigger
          className="min-h-0 flex-1 overflow-y-auto px-0.5 [mask-image:linear-gradient(to_bottom,#000_calc(100%-10px),transparent_100%)]"
          onContextMenuCapture={(event) => {
            const id = (event.target as Element).closest("[data-profile]")?.getAttribute("data-profile");
            setMenu(config.profiles.find((profile) => profile.id === id) ?? null);
          }}
        >
          {visibleProfiles.length === 0 ? (
            <Hint className="px-2 py-3 text-xs">{t.noProfilesMatch}</Hint>
          ) : (
            <ul className="grid gap-0.5 pb-3">
              {visibleProfiles.map(({ profile, index }) => (
                <ProfileRow
                  key={profile.id}
                  profile={profile}
                  index={index}
                  activeDrag={activeDrag}
                  current={profile.id === props.current}
                  live={anyConnected && profile.id === props.activeProfileId}
                  appPath={profile.auto_switch?.apps.map((bundle) => paths.get(bundle)).find((path) => path !== undefined)}
                  renaming={renaming === profile.id}
                  onClick={() => props.onProfile(profile.id)}
                  onRename={() => setRenaming(profile.id)}
                  onRenamed={(name) => {
                    setRenaming(null);
                    if (name !== null && name !== profile.name) rename(profile.id, name);
                  }}
                />
              ))}
            </ul>
          )}
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menu ? (
            <>
              <ContextMenuItem onClick={() => setRenaming(menu.id)}>{t.rename}</ContextMenuItem>
              <ContextMenuItem
                onClick={() => {
                  let made = "";
                  change((base) => {
                    const copy = duplicateProfile(base, menu.id, t.profileCopy(menu.name || t.newProfile));
                    made = copy?.id ?? "";
                    return copy?.config ?? null;
                  });
                  if (made) props.onProfile(made);
                }}
              >
                {t.duplicate}
              </ContextMenuItem>
              <ContextMenuItem disabled={menu.id === config.default_profile_id} onClick={() => change((base) => ({ ...base, default_profile_id: menu.id }))}>
                {t.makeDefault}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem onClick={() => props.onExportProfile(menu.id)}>{t.exportProfile}</ContextMenuItem>
              <ContextMenuItem onClick={() => props.onCopyShareLink(menu.id)}>{t.copyShareLink}</ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem disabled={config.profiles.length < 2} onClick={() => change((base) => removeProfile(base, menu.id))}>
                {t.deleteProfile}
              </ContextMenuItem>
            </>
          ) : (
            <ContextMenuItem onClick={props.onAddProfile}>{t.addProfile}</ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>

      {/* Optional Non-Intrusive Update Pill */}
      {props.availableUpdate && (
        <div className="px-0.5 pt-1">
          <button
            type="button"
            className="flex h-7.5 w-full cursor-default items-center gap-2 rounded-[8px] bg-focus-soft px-2.5 text-left text-xs font-medium text-focus transition-colors outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-focus/45"
            onClick={props.onTriggerUpdate}
          >
            <ArrowCircleUpIcon weight="fill" className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{t.updateAvailable(props.availableUpdate)}</span>
          </button>
        </div>
      )}

      {/* Borderless Bottom Device Capsule + Settings Trigger */}
      <div className="flex shrink-0 items-center gap-1.5 px-0.5 pt-1.5">
        <button
          type="button"
          className="flex h-10 min-w-0 flex-1 cursor-default items-center gap-2.5 rounded-[9px] bg-dock px-2.5 text-left transition-colors outline-none hover:bg-dock-hover focus-visible:ring-2 focus-visible:ring-focus/45"
          onClick={() => props.onOpenDevices(!primaryDevice)}
        >
          <Dot on={Boolean(primaryDevice?.connected)} />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="truncate text-sm font-medium leading-[15px] text-foreground">
              {primaryDevice ? primaryDevice.name : t.connectPhone}
            </span>
            <span className="truncate text-xs leading-[13px] text-faint">
              {primaryDevice
                ? `${primaryDevice.connected ? t.connected : t.notConnected}${extraCount > 0 ? ` · +${extraCount}` : ""}`
                : t.devices}
            </span>
          </span>
        </button>

        <button
          type="button"
          aria-label={t.settings}
          title={
            !props.canPostEvents
              ? `${t.permissionNeeded} — ${t.settings}`
              : `${t.settings} (${shortcutBadge(props.platform, "settings")})`
          }
          className="relative grid h-10 w-8.5 shrink-0 cursor-default place-items-center rounded-[9px] text-muted-foreground transition-colors outline-none hover:bg-dock-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45"
          onClick={props.onOpenSettings}
        >
          <GearSixIcon className="size-4" />
          {!props.canPostEvents && (
            <span
              aria-label={t.permissionNeeded}
              title={t.permissionNeeded}
              className="absolute top-2 right-1.5 size-1.5 rounded-full bg-warn ring-2 ring-shell"
            />
          )}
        </button>
      </div>
    </aside>
  );
}

function ProfileRow(props: {
  profile: Profile;
  index: number;
  activeDrag: ActiveDrag;
  current: boolean;
  live: boolean;
  appPath: string | undefined;
  renaming: boolean;
  onClick: () => void;
  onRename: () => void;
  onRenamed: (name: string | null) => void;
}) {
  const { profile, index, activeDrag } = props;
  const committed = useRef(false);
  const drag = useDraggable({
    id: "drag-profile:" + profile.id,
    data: { dragKind: "profile", profileId: profile.id, index, name: profile.name || t.newProfile },
    disabled: props.renaming,
  });
  const drop = useDroppable({
    id: "drop-profile:" + profile.id,
    data: { dropKind: "profile", profileId: profile.id, index },
  });

  useEffect(() => {
    if (props.renaming) committed.current = false;
  }, [props.renaming]);

  const finishRename = (value: string | null) => {
    if (committed.current) return;
    committed.current = true;
    props.onRenamed(value);
  };

  const isReorderOver = drop.isOver && activeDrag?.kind === "profile" && activeDrag.index !== index;
  const isKeyDropOver = drop.isOver && activeDrag?.kind === "key" && !props.current;

  if (props.renaming) {
    return (
      <li>
        <input
          autoFocus
          aria-label={t.profileName}
          className={cn(fieldClass, "h-[31px] px-2")}
          defaultValue={profile.name}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              finishRename(event.currentTarget.value);
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              finishRename(null);
            }
          }}
          onBlur={(event) => finishRename(event.currentTarget.value)}
        />
      </li>
    );
  }

  return (
    <li ref={drop.setNodeRef}>
      <button
        {...drag.attributes}
        {...drag.listeners}
        ref={drag.setNodeRef}
        type="button"
        data-profile={profile.id}
        className={cn(
          rowClass,
          props.current && currentClass,
          drag.isDragging && "opacity-40",
          isReorderOver && (index > (activeDrag.kind === "profile" ? activeDrag.index : 0) ? afterLine : beforeLine),
          isKeyDropOver && "bg-focus-soft text-focus ring-1 ring-focus/60",
        )}
        aria-current={props.current ? "page" : undefined}
        onClick={props.onClick}
        onDoubleClick={props.onRename}
      >
        {props.appPath ? (
          <AppIcon path={props.appPath} className="size-4" />
        ) : (
          <span className={cn("grid size-4 shrink-0 place-items-center", props.current ? "text-foreground" : "text-faint")}>
            <SquaresFourIcon className="size-3.5" />
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{profile.name || t.newProfile}</span>
        {props.live && <Dot on />}
      </button>
    </li>
  );
}
