import {
  ArrowSquareOutIcon,
  CheckIcon,
  DotsThreeIcon,
  FolderIcon,
  GlobeIcon,
  ImageIcon,
  KeyboardIcon,
  LightningIcon,
  PlayIcon,
  PlayPauseIcon,
  PlusIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SpeakerHighIcon,
  SpeakerLowIcon,
  SpeakerSlashIcon,
  TerminalWindowIcon,
  TextTIcon,
  XIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import { useEffect, useState } from "react";
import type { Pending } from "./ActionPicker";
import { api, describe, imageUrl } from "./api";
import { AppIcon, appName, displayName, fileName, isAppPath, useInstalledApps } from "./apps";
import { prefersDarkGlyph } from "./contrast";
import type { Change } from "./document";
import type { Action } from "./generated/Action";
import type { Button } from "./generated/Button";
import type { Icon } from "./generated/Icon";
import type { InstalledApp } from "./generated/InstalledApp";
import type { MediaKey } from "./generated/MediaKey";
import type { Platform } from "./generated/Platform";
import type { Preview } from "./generated/Preview";
import { HotkeyField } from "./HotkeyField";
import { lang, t } from "./i18n";
import { BuiltinGlyph } from "./IconPicker";
import { Hint, Inspector, InspectorBody, InspectorHeader, Section, TitleField } from "./Inspector";
import { KeyFace } from "./KeyFace";
import { countButtons, updateButton } from "./model";
import { PALETTE } from "./palette";
import { shortcutBadge } from "./platform";
import { Button as UIButton } from "./ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Input } from "./ui/input";
import { Kbd } from "./ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Swatch, SwatchGroup } from "./ui/swatch";
import { Textarea } from "./ui/textarea";
import { VisualPicker } from "./VisualPicker";

type ActionKind = keyof typeof t.actions;
export type Run = { id: string; status: "running" | "ok" | "failed"; message?: string; output?: string | null };

const MEDIA_TILES: { key: MediaKey; icon: typeof PlayPauseIcon }[] = [
  { key: "previous_track", icon: SkipBackIcon },
  { key: "play_pause", icon: PlayPauseIcon },
  { key: "next_track", icon: SkipForwardIcon },
  { key: "volume_down", icon: SpeakerLowIcon },
  { key: "volume_up", icon: SpeakerHighIcon },
  { key: "mute", icon: SpeakerSlashIcon },
];

const ACTION_CARDS: { kind: Exclude<ActionKind, "none">; icon: typeof KeyboardIcon }[] = [
  { kind: "hotkey", icon: KeyboardIcon },
  { kind: "open", icon: ArrowSquareOutIcon },
  { kind: "media", icon: PlayIcon },
  { kind: "shell", icon: TerminalWindowIcon },
  { kind: "text", icon: TextTIcon },
  { kind: "folder", icon: FolderIcon },
  { kind: "macos_shortcut", icon: LightningIcon },
];

function isUrl(target: string): boolean {
  return target.includes("://") || target.startsWith("mailto:");
}

function opensFile(button: Button): boolean {
  return button.action?.type === "open" && button.action.target !== "" && !isUrl(button.action.target);
}

function emptyAction(kind: "open" | "text" | "macos_shortcut" | "shell"): Action {
  switch (kind) {
    case "open":
      return { type: "open", target: "" };
    case "text":
      return { type: "text", text: "" };
    case "macos_shortcut":
      return { type: "macos_shortcut", name: "" };
    case "shell":
      return { type: "shell", command: "" };
  }
}

function actionIcon(kind: ActionKind) {
  switch (kind) {
    case "hotkey":
      return KeyboardIcon;
    case "open":
      return ArrowSquareOutIcon;
    case "media":
      return PlayIcon;
    case "shell":
      return TerminalWindowIcon;
    case "text":
      return TextTIcon;
    case "macos_shortcut":
      return LightningIcon;
    case "folder":
      return FolderIcon;
    default:
      return PlusIcon;
  }
}

function shortPath(path: string | undefined): string {
  if (!path) return "~";
  return path.replace(/^\/Users\/[^/]+/, "~");
}

function visualSummary(button: Button, installed: InstalledApp[]): string {
  const icon = button.icon;
  if (!icon) return t.removeImage;
  if (icon.type === "builtin") return icon.name.replaceAll("-", " ");
  if (icon.type === "emoji") return `${t.emoji} · ${icon.value}`;
  if (icon.type === "app_icon") {
    const target = button.action?.type === "open" ? button.action.target : "";
    return target ? displayName(target, installed) : t.appIcon;
  }
  return t.uploadedImage;
}

export function KeyInspector(props: {
  button: Button;
  preview: Preview | undefined;
  previews: Record<string, Preview>;
  platform: Platform;
  fresh: boolean;
  pending: Pending | undefined;
  run: Run | undefined;
  change: Change;
  onRun: () => void;
  onOpenFolder: (id: string) => void;
  onCopy: (cut: boolean) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onError: (message: string) => void;
}) {
  const { button, platform, change, fresh, onError } = props;
  const installed = useInstalledApps();
  const actualKind: ActionKind = button.folder ? "folder" : (button.action?.type ?? "none");
  const [pendingHotkey, setPendingHotkey] = useState(props.pending === "hotkey" && actualKind === "none");
  const actionKind: ActionKind = actualKind === "none" && pendingHotkey ? "hotkey" : actualKind;
  const [pickingAction, setPickingAction] = useState(actionKind === "none");
  const [visualOpen, setVisualOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // Keep action picker visibility synced if Undo/Redo changes the key's action externally.
  useEffect(() => {
    if (actualKind !== "none") {
      setPendingHotkey(false);
      setPickingAction(false);
    } else if (!pendingHotkey) {
      setPickingAction(true);
    }
  }, [actualKind, pendingHotkey]);

  const edit = (update: (button: Button) => Button, merge?: string) => change((config) => updateButton(config, button.id, update), merge);
  const setAction = (action: Action | undefined, merge?: string) => edit((current) => ({ ...current, action }), merge);
  const setIcon = (icon: Icon | undefined) => edit((current) => ({ ...current, icon }));

  const chooseAction = (kind: ActionKind) => {
    setPendingHotkey(kind === "hotkey");
    setPickingAction(kind === "none");
    edit((current) => {
      const base = { ...current, action: undefined, folder: undefined };
      if (kind === "folder") return { ...base, folder: current.folder ?? { pages: [{ buttons: [] }] } };
      if (kind === "media") return { ...base, action: { type: "media", key: "play_pause" } };
      if (kind === "open" || kind === "text" || kind === "macos_shortcut" || kind === "shell") return { ...base, action: emptyAction(kind) };
      return base;
    });
  };

  const pick = async (kind: "target" | "folder") => {
    try {
      return (await api.pick(kind)).path;
    } catch (failure) {
      onError(describe(failure));
      return null;
    }
  };

  const pickTarget = async (kind: "target" | "folder" = "target") => {
    const path = await pick(kind);
    if (!path) return;
    const app = appName(path);
    const label = app || (kind === "folder" ? fileName(path) : "");
    edit((current) => ({
      ...current,
      action: { type: "open", target: path },
      icon: current.icon ?? (isAppPath(path) ? { type: "app_icon" } : undefined),
      title: current.title || label,
    }));
  };

  const action = button.action;
  const runnable = action !== undefined && !button.folder;
  const canAppIcon = opensFile(button);
  const target = button.action?.type === "open" ? button.action.target : "";
  const custom = button.background_color !== undefined && !PALETTE.some((swatch) => swatch.hex === button.background_color);
  const availableCards = ACTION_CARDS.filter((item) => item.kind !== "macos_shortcut" || platform === "macos" || actionKind === "macos_shortcut");
  const ActiveActionIcon = actionIcon(actionKind);

  return (
    <Inspector>
      {/* Borderless 46px Header: Clickable Key Preview + Title + Run + Overflow Menu */}
      <InspectorHeader>
        <button
          type="button"
          title={t.image}
          aria-label={t.image}
          className="relative size-7 shrink-0 cursor-default overflow-hidden transition-transform active:scale-95"
          onClick={() => setVisualOpen((open) => !open)}
        >
          <KeyFace button={button} preview={props.preview} previews={props.previews} compact />
        </button>

        <div className="min-w-0 flex-1">
          <TitleField
            data-title-field=""
            aria-label={t.name}
            placeholder={t.untitled}
            value={button.title}
            autoFocus={fresh && actionKind === "none" && !button.folder}
            onChange={(event) => edit((current) => ({ ...current, title: event.target.value }), "title:" + button.id)}
          />
        </div>

        {runnable && (
          <UIButton size="sm" disabled={props.run?.status === "running"} onClick={props.onRun} title={`${t.run} (${shortcutBadge(platform, "run")})`}>
            <PlayIcon weight="fill" className="size-2.5" />
            {t.run}
          </UIButton>
        )}

        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger render={<UIButton variant="ghost" size="icon-sm" aria-label={t.moreActions} title={t.moreActions} />}>
            <DotsThreeIcon weight="bold" className="size-4" />
          </PopoverTrigger>
          <PopoverContent side="bottom" align="end" className="w-44 p-1">
            <div className="grid gap-0.5">
              <MenuAction
                label={t.duplicate}
                kbd={shortcutBadge(platform, "duplicate")}
                onClick={() => {
                  setMoreOpen(false);
                  props.onDuplicate();
                }}
              />
              <MenuAction
                label={t.copy}
                kbd={shortcutBadge(platform, "copy")}
                onClick={() => {
                  setMoreOpen(false);
                  props.onCopy(false);
                }}
              />
              <MenuAction
                label={t.cut}
                kbd={shortcutBadge(platform, "cut")}
                onClick={() => {
                  setMoreOpen(false);
                  props.onCopy(true);
                }}
              />
              <div className="my-1 h-px bg-border" />
              <MenuAction
                label={t.deleteKey}
                kbd={shortcutBadge(platform, "delete")}
                destructive
                onClick={() => {
                  setMoreOpen(false);
                  props.onDelete();
                }}
              />
            </div>
          </PopoverContent>
        </Popover>
      </InspectorHeader>

      {/* Unified Single-Scroll Body: Action + Appearance (Zero tab switching!) */}
      <InspectorBody>
        {/* 1. Action Section */}
        <Section>
          {pickingAction ? (
            <div className="grid gap-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-faint">{t.action}</h3>
                {actionKind !== "none" && (
                  <UIButton variant="ghost" size="sm" className="h-6 px-2 text-muted-foreground" onClick={() => setPickingAction(false)}>
                    {t.cancel}
                  </UIButton>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {availableCards.map((item) => {
                  const Icon = item.icon;
                  const active = actionKind === item.kind;
                  return (
                    <button
                      key={item.kind}
                      type="button"
                      className={cn(
                        "flex h-9 cursor-default items-center gap-2 rounded-lg border px-2.5 text-left text-sm font-medium shadow-control transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus/45",
                        active ? "border-focus bg-focus-soft text-focus" : "bg-field text-foreground hover:border-input-hover hover:bg-secondary",
                      )}
                      onClick={() => chooseAction(item.kind)}
                    >
                      <Icon className={cn("size-4 shrink-0", !active && "text-muted-foreground")} />
                      <span className="min-w-0 truncate">{t.actionCards[item.kind]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid gap-2.5">
              {/* Action Type Header Pill */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="grid size-5.5 place-items-center rounded-md bg-accent text-foreground">
                    <ActiveActionIcon className="size-3.5" />
                  </span>
                  <span className="text-sm font-semibold text-foreground">{t.actions[actionKind]}</span>
                </div>
                <UIButton variant="ghost" size="sm" className="h-6 px-2 text-muted-foreground" onClick={() => setPickingAction(true)}>
                  {t.change.replace("…", "")}
                </UIButton>
              </div>

              {/* Bespoke Editor per Action Type */}
              {actionKind === "hotkey" && (
                <HotkeyField
                  value={action?.type === "hotkey" ? action.keys : ""}
                  platform={platform}
                  record={fresh && props.pending === "hotkey"}
                  onCommit={(keys) => setAction({ type: "hotkey", keys }, "hotkey:" + button.id)}
                />
              )}

              {actionKind === "media" && action?.type === "media" && (
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t.actions.media}>
                  {MEDIA_TILES.map(({ key, icon: TileIcon }) => {
                    const selected = action.key === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={cn(
                          "flex h-13 cursor-default flex-col items-center justify-center gap-1 rounded-lg border px-1 text-xs font-medium shadow-control transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus/45",
                          selected
                            ? "border-focus bg-focus-soft text-focus"
                            : "bg-field text-muted-foreground hover:border-input-hover hover:bg-secondary hover:text-foreground",
                        )}
                        onClick={() => setAction({ type: "media", key })}
                      >
                        <TileIcon weight={selected ? "fill" : "regular"} className="size-4" />
                        <span className="max-w-full truncate px-0.5">{t.mediaShort[key]}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {actionKind === "open" && action?.type === "open" && (
                <OpenField
                  target={action.target}
                  platform={platform}
                  installed={installed}
                  autoFocus={fresh && props.pending === "url"}
                  onChange={(nextTarget) => setAction({ type: "open", target: nextTarget }, "open:" + button.id)}
                  onPickApp={(app) =>
                    edit((current) => ({
                      ...current,
                      action: { type: "open", target: app.path },
                      icon: { type: "app_icon" },
                      title: current.title || app.name,
                    }))
                  }
                  onPick={(kind) => void pickTarget(kind)}
                />
              )}

              {actionKind === "shell" && action?.type === "shell" && (
                <div className="overflow-hidden rounded-lg border border-input bg-code">
                  <div className="flex h-7 items-center justify-between border-b px-2.5 text-xs text-faint">
                    <span className="font-mono">{platform === "windows" ? "pwsh" : "zsh"}</span>
                    <button
                      type="button"
                      title={action.working_directory ?? t.homeFolder}
                      className="max-w-44 cursor-default truncate rounded-sm bg-secondary px-1.5 py-0.5 font-mono text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                      onClick={() => void pick("folder").then((path) => path && setAction({ ...action, working_directory: path }))}
                    >
                      {shortPath(action.working_directory)}
                    </button>
                  </div>
                  <textarea
                    className="block min-h-20 w-full resize-y bg-transparent px-2.5 py-2 font-mono text-sm leading-relaxed text-foreground outline-none placeholder:text-faint"
                    aria-label={t.command}
                    placeholder="make deploy"
                    spellCheck={false}
                    value={action.command}
                    autoFocus={fresh}
                    onChange={(event) => setAction({ ...action, command: event.target.value }, "shell:" + button.id)}
                  />
                  {props.run && <ShellRunDrawer run={props.run} />}
                </div>
              )}

              {actionKind === "text" && action?.type === "text" && (
                <div className="grid gap-1.5">
                  <Textarea
                    className="min-h-24"
                    aria-label={t.actions.text}
                    placeholder={t.textPlaceholder}
                    value={action.text}
                    autoFocus={fresh}
                    onChange={(event) => setAction({ type: "text", text: event.target.value }, "text:" + button.id)}
                  />
                  <span className="text-xs text-faint tabular-nums">{action.text.length}</span>
                </div>
              )}

              {actionKind === "macos_shortcut" && action?.type === "macos_shortcut" && (
                <ShortcutField value={action.name} onChange={(name) => setAction({ type: "macos_shortcut", name }, "shortcut:" + button.id)} />
              )}

              {actionKind === "folder" && button.folder && (
                <div className="grid gap-2.5 rounded-lg border bg-code p-2.5">
                  {(button.folder.pages[0]?.buttons.length ?? 0) > 0 && (
                    <div className="grid grid-cols-4 gap-1.5">
                      {button.folder.pages[0]!.buttons.slice(0, 4).map((child) => (
                        <div key={child.id} className="relative aspect-square overflow-hidden">
                          <KeyFace button={child} preview={props.previews[child.id]} previews={props.previews} compact />
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <Hint className="text-xs tabular-nums">{t.keysInside(countButtons(button))}</Hint>
                    <UIButton size="sm" onClick={() => props.onOpenFolder(button.id)}>
                      {t.openFolder}
                    </UIButton>
                  </div>
                </div>
              )}

              {props.run && actionKind !== "shell" && <RunResult run={props.run} />}
            </div>
          )}
        </Section>

        {/* 2. Appearance Section (Always 1 click away, separated by ONE crisp hairline) */}
        <Section
          title={t.background}
          separated
          accessory={<span className="font-mono text-xs text-faint">{button.background_color ?? "#1F1F1F"}</span>}
        >
          {props.preview?.covers ? (
            <Hint className="text-xs">{t.coversBackground}</Hint>
          ) : (
            <>
              <SwatchGroup
                aria-label={t.background}
                value={button.background_color ?? ""}
                onValueChange={(value) => edit((current) => ({ ...current, background_color: (value as string) || undefined }))}
              >
                <Swatch value="" color="var(--key)" aria-label={t.none} title={t.none} />
                {PALETTE.map((swatch) => (
                  <Swatch key={swatch.hex} value={swatch.hex} color={swatch.hex} aria-label={swatch[lang]} title={swatch[lang]} />
                ))}
                <label
                  title={t.customColor}
                  className={cn(
                    "relative grid size-5 shrink-0 cursor-default place-items-center rounded-full border border-dashed border-input-hover text-faint transition-transform hover:scale-110 has-focus-visible:ring-2 has-focus-visible:ring-focus",
                    custom && "border-none ring-2 ring-foreground ring-offset-2 ring-offset-background",
                  )}
                  style={custom ? { background: button.background_color } : undefined}
                >
                  {!custom && <PlusIcon className="size-3" />}
                  <input
                    type="color"
                    className="absolute inset-0 cursor-default opacity-0"
                    aria-label={t.customColor}
                    value={(button.background_color ?? "#1F1F1F").toLowerCase()}
                    onChange={(event) => edit((current) => ({ ...current, background_color: event.target.value.toUpperCase() }), "color:" + button.id)}
                  />
                </label>
              </SwatchGroup>
              {custom && prefersDarkGlyph(button.background_color) && <Hint className="text-xs">{t.darkGlyph}</Hint>}
            </>
          )}

          {/* Compact Visual Trigger -> Spacious Left Floating Popover (Notion / Raycast Craft) */}
          <Popover open={visualOpen} onOpenChange={setVisualOpen}>
            <PopoverTrigger className="flex h-9 w-full cursor-default items-center gap-2.5 rounded-lg border bg-field px-2 text-left text-sm text-foreground shadow-control transition-colors outline-none hover:border-input-hover hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45">
              <VisualThumb button={button} preview={props.preview} target={target} />
              <span className="min-w-0 flex-1 truncate font-medium capitalize">{visualSummary(button, installed)}</span>
              <span className="shrink-0 text-xs text-faint">{t.change.replace("…", "")}</span>
            </PopoverTrigger>
            <PopoverContent side="left" align="start" sideOffset={12} className="w-[336px] p-3">
              <VisualPicker
                button={button}
                platform={platform}
                canAppIcon={canAppIcon}
                target={target}
                onIcon={setIcon}
                onError={onError}
              />
            </PopoverContent>
          </Popover>
        </Section>
      </InspectorBody>
    </Inspector>
  );
}

function VisualThumb({ button, preview, target }: { button: Button; preview: Preview | undefined; target: string }) {
  if (button.icon?.type === "builtin") {
    return (
      <span className="grid size-5.5 shrink-0 place-items-center rounded-md bg-accent text-foreground">
        <BuiltinGlyph name={button.icon.name} className="size-3.5" />
      </span>
    );
  }
  if (button.icon?.type === "app_icon" && target) {
    return <AppIcon path={target} className="size-5.5" />;
  }
  if (button.icon?.type === "image" && preview) {
    return <img src={imageUrl(preview.id)} alt="" className="size-5.5 shrink-0 rounded-md object-cover" />;
  }
  if (button.icon?.type === "emoji") {
    return (
      <span className="grid size-5.5 shrink-0 place-items-center rounded-md bg-accent text-sm leading-none">
        {button.icon.value}
      </span>
    );
  }
  return (
    <span className="grid size-5.5 shrink-0 place-items-center rounded-md bg-secondary text-faint">
      <ImageIcon className="size-3.5" />
    </span>
  );
}

function MenuAction({
  label,
  kbd,
  destructive = false,
  onClick,
}: {
  label: string;
  kbd?: string;
  destructive?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-7 w-full cursor-default items-center justify-between rounded-sm px-2 text-left text-sm transition-colors outline-none",
        destructive ? "text-destructive hover:bg-destructive-soft" : "text-foreground hover:bg-secondary",
      )}
      onClick={onClick}
    >
      <span>{label}</span>
      {kbd && <Kbd>{kbd}</Kbd>}
    </button>
  );
}

function ShellRunDrawer({ run }: { run: Run }) {
  return (
    <div role={run.status === "failed" ? "alert" : "status"} className="grid gap-1 border-t bg-background px-2.5 py-2">
      {run.status === "running" && <span className="text-xs text-muted-foreground">{t.run}…</span>}
      {run.status === "ok" && (
        <span className="flex items-center gap-1.5 text-xs font-semibold text-ok">
          <CheckIcon weight="bold" className="size-3" />
          {t.ran}
        </span>
      )}
      {run.status === "failed" && <span className="text-xs font-medium text-destructive">{run.message}</span>}
      {run.output && (
        <pre className="max-h-32 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{run.output}</pre>
      )}
    </div>
  );
}

function RunResult({ run }: { run: Run }) {
  if (run.status === "running") return <Hint className="text-xs">{t.run}…</Hint>;
  if (run.status === "ok") {
    return (
      <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-ok">
        <CheckIcon weight="bold" className="size-3.5" />
        {t.ran}
      </p>
    );
  }
  return (
    <p role="alert" className="text-xs text-destructive">
      {run.message}
    </p>
  );
}

function OpenField({
  target,
  platform,
  installed,
  autoFocus,
  onChange,
  onPickApp,
  onPick,
}: {
  target: string;
  platform: Platform;
  installed: InstalledApp[];
  autoFocus: boolean;
  onChange: (target: string) => void;
  onPickApp: (app: InstalledApp) => void;
  onPick: (kind: "target" | "folder") => void;
}) {
  const [typing, setTyping] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);

  if (target !== "" && !isUrl(target) && !typing) {
    return (
      <div className="grid gap-2">
        <div className="flex items-center gap-2.5 rounded-lg border border-input bg-field p-2 shadow-control" title={target}>
          <AppIcon path={target} className="size-7" />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className="truncate text-sm font-semibold">{displayName(target, installed)}</span>
            <span className="truncate font-mono text-xs text-faint">{shortPath(target)}</span>
          </div>
          <UIButton
            variant="ghost"
            size="icon-sm"
            aria-label={t.clear}
            onClick={() => {
              setTyping(true);
              onChange("");
            }}
          >
            <XIcon className="size-3" />
          </UIButton>
        </div>
        <div className="flex gap-1.5">
          <AppPickerPopover apps={installed} open={appsOpen} onOpenChange={setAppsOpen} onPick={onPickApp} />
          <UIButton size="sm" className="flex-1" onClick={() => onPick("target")}>
            {t.choose}
          </UIButton>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <GlobeIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
          <Input
            className="pl-7"
            aria-label={t.actions.open}
            placeholder={t.openPlaceholder}
            value={target}
            spellCheck={false}
            autoFocus={autoFocus || typing}
            onChange={(event) => {
              setTyping(true);
              onChange(event.target.value);
            }}
            onBlur={() => setTyping(false)}
          />
        </div>
      </div>
      <div className="flex gap-1.5">
        <AppPickerPopover apps={installed} open={appsOpen} onOpenChange={setAppsOpen} onPick={onPickApp} />
        <UIButton size="sm" className="flex-1" onClick={() => onPick("target")}>
          {t.choose}
        </UIButton>
        {platform === "windows" && (
          <UIButton size="sm" onClick={() => onPick("folder")}>
            {t.actions.folder}
          </UIButton>
        )}
      </div>
    </div>
  );
}

function AppPickerPopover({
  apps,
  open,
  onOpenChange,
  onPick,
}: {
  apps: InstalledApp[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (app: InstalledApp) => void;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={<UIButton size="sm" className="flex-1" />}>{t.apps}</PopoverTrigger>
      <PopoverContent side="left" align="start" className="w-64">
        <Command>
          <CommandInput placeholder={t.searchApps} autoFocus />
          <CommandList className="mt-1">
            <CommandEmpty>{t.noApps}</CommandEmpty>
            {apps.map((app) => (
              <CommandItem
                key={app.path}
                value={app.name + " " + app.bundle_id}
                onSelect={() => {
                  onOpenChange(false);
                  onPick(app);
                }}
              >
                <AppIcon path={app.path} />
                <span className="truncate">{app.name}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function ShortcutField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [names, setNames] = useState<string[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    api.shortcuts().then(setNames, () => setNames([]));
  }, []);

  return (
    <div className="flex gap-1.5">
      <Input
        aria-label={t.actions.macos_shortcut}
        placeholder={t.shortcutPlaceholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {names.length > 0 && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger render={<UIButton size="sm" />}>{t.choose}</PopoverTrigger>
          <PopoverContent side="left" align="start" className="w-60">
            <Command>
              <CommandInput placeholder={t.shortcutPlaceholder} autoFocus />
              <CommandList className="mt-1">
                {names.map((name) => (
                  <CommandItem
                    key={name}
                    value={name}
                    onSelect={() => {
                      setOpen(false);
                      onChange(name);
                    }}
                  >
                    <LightningIcon className="size-3.5 text-muted-foreground" />
                    <span className="truncate">{name}</span>
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
