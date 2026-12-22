import {
  ArrowSquareOutIcon,
  DotsThreeIcon,
  FolderIcon,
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
import { lazy, Suspense, useEffect, useState } from "react";
import { KeyFace } from "@/features/deck/KeyFace";
import type { Pending } from "@/features/inspector/ActionPicker";
import { ColorSwatches } from "@/features/inspector/ColorSwatches";
import { Hint, Inspector, InspectorBody, InspectorHeader, Section, TitleField } from "@/features/inspector/Inspector";
import { OpenField } from "@/features/inspector/OpenField";
import { RunResult, ShellRunDrawer, type Run } from "@/features/inspector/ShellRunDrawer";
import { AppIcon } from "@/features/pickers/AppIcon";
import { HotkeyField } from "@/features/pickers/HotkeyField";
import { BuiltinGlyph } from "@/features/pickers/IconPicker";
import type { Action } from "@/generated/Action";
import type { Button } from "@/generated/Button";
import type { Icon } from "@/generated/Icon";
import type { InstalledApp } from "@/generated/InstalledApp";
import type { MediaKey } from "@/generated/MediaKey";
import type { Platform } from "@/generated/Platform";
import type { Preview } from "@/generated/Preview";
import { api, describe, imageUrl } from "@/lib/api";
import { displayName, fileName, isUrl, makeOpenKey, shortPath, useInstalledApps } from "@/lib/apps";
import type { Change } from "@/lib/document";
import { t } from "@/lib/i18n";
import { countButtons, updateButton } from "@/lib/model";
import { shortcutBadge } from "@/lib/platform";
import { Button as UIButton } from "@/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { Input } from "@/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { Textarea } from "@/ui/textarea";

const VisualPicker = lazy(() =>
  import("@/features/pickers/VisualPicker").then((mod) => ({ default: mod.VisualPicker })),
);

export type { Run };

type ActionKind = keyof typeof t.actions;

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
  const setIcon = (icon: Icon | undefined, merge?: string) => edit((current) => ({ ...current, icon }), merge);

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
    const init = makeOpenKey(path, kind === "folder" ? fileName(path) : "");
    edit((current) => ({
      ...current,
      action: init.action,
      icon: current.icon ?? init.icon,
      title: current.title || init.title,
    }));
  };

  const action = button.action;
  const runnable = action !== undefined && !button.folder;
  const canAppIcon = opensFile(button);
  const target = button.action?.type === "open" ? button.action.target : "";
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
          className="relative size-7 shrink-0 cursor-default rounded-[22.37%] outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-focus"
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

        <DropdownMenu>
          <DropdownMenuTrigger render={<UIButton variant="ghost" size="icon-sm" aria-label={t.moreActions} title={t.moreActions} />}>
            <DotsThreeIcon weight="bold" className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onClick={props.onDuplicate}>
              <span>{t.duplicate}</span>
              <DropdownMenuShortcut>{shortcutBadge(platform, "duplicate")}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => props.onCopy(false)}>
              <span>{t.copy}</span>
              <DropdownMenuShortcut>{shortcutBadge(platform, "copy")}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => props.onCopy(true)}>
              <span>{t.cut}</span>
              <DropdownMenuShortcut>{shortcutBadge(platform, "cut")}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onClick={props.onDelete}>
              <span>{t.deleteKey}</span>
              <DropdownMenuShortcut>{shortcutBadge(platform, "delete")}</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </InspectorHeader>

      <InspectorBody>
        {/* 1. Action Section */}
        <Section>
          {pickingAction ? (
            <div className="grid gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-faint">{t.action}</h3>
                <div className="flex items-center gap-1">
                  {actionKind !== "none" && (
                    <>
                      <UIButton variant="ghost" size="sm" className="h-6 px-2 text-muted-foreground" onClick={() => chooseAction("none")}>
                        {t.clearAction}
                      </UIButton>
                      <UIButton variant="ghost" size="sm" className="h-6 px-2 text-muted-foreground" onClick={() => setPickingAction(false)}>
                        {t.cancel}
                      </UIButton>
                    </>
                  )}
                </div>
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
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="grid size-5.5 place-items-center rounded-md bg-accent text-foreground">
                    <ActiveActionIcon className="size-3.5" />
                  </span>
                  <span className="text-sm font-semibold text-foreground">{t.actions[actionKind]}</span>
                </div>
                <UIButton variant="ghost" size="sm" className="h-6 px-2 text-muted-foreground" onClick={() => setPickingAction(true)}>
                  {t.change}
                </UIButton>
              </div>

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
                <div className="overflow-hidden rounded-lg border border-input bg-code transition-shadow focus-within:border-focus focus-within:ring-2 focus-within:ring-focus-soft">
                  <div className="flex h-7 items-center justify-between gap-1 border-b px-2.5 text-xs text-faint">
                    <span className="font-mono">{platform === "windows" ? "pwsh" : "zsh"}</span>
                    <div className="flex min-w-0 items-center gap-1">
                      <button
                        type="button"
                        title={action.working_directory ?? t.homeFolder}
                        className="max-w-40 cursor-default truncate rounded-sm bg-secondary px-1.5 py-0.5 font-mono text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45"
                        onClick={() => void pick("folder").then((path) => path && setAction({ ...action, working_directory: path }))}
                      >
                        {shortPath(action.working_directory)}
                      </button>
                      {action.working_directory && (
                        <button
                          type="button"
                          aria-label={t.resetFolder}
                          title={t.resetFolder}
                          className="grid size-4.5 shrink-0 cursor-default place-items-center rounded-sm text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45"
                          onClick={() => setAction({ ...action, working_directory: undefined })}
                        >
                          <XIcon className="size-2.5" />
                        </button>
                      )}
                    </div>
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
                  <span className="text-xs text-faint tabular-nums">{t.characters(action.text.length)}</span>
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

        {/* 2. Appearance Section */}
        <Section
          title={t.background}
          separated
          accessory={<span className="font-mono text-xs text-faint">{button.background_color ?? "#1F1F1F"}</span>}
        >
          {props.preview?.covers ? (
            <Hint className="text-xs">{t.coversBackground}</Hint>
          ) : (
            <ColorSwatches
              value={button.background_color}
              showHexInput
              onChange={(color, merge) =>
                edit((current) => ({ ...current, background_color: color }), merge ? "color:" + button.id : undefined)
              }
            />
          )}

          <Popover open={visualOpen} onOpenChange={setVisualOpen}>
            <PopoverTrigger className="flex h-9 w-full cursor-default items-center gap-2.5 rounded-lg border bg-field px-2 text-left text-sm text-foreground shadow-control transition-colors outline-none hover:border-input-hover hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45">
              <VisualThumb button={button} preview={props.preview} target={target} />
              <span className="min-w-0 flex-1 truncate font-medium">{visualSummary(button, installed)}</span>
              <span className="shrink-0 text-xs text-faint">{t.change}</span>
            </PopoverTrigger>
            <PopoverContent side="left" align="start" sideOffset={12} className="w-[336px] p-3">
              <Suspense fallback={<Hint className="py-6 text-center text-xs">{t.loading}</Hint>}>
                <VisualPicker
                  button={button}
                  preview={props.preview}
                  platform={platform}
                  canAppIcon={canAppIcon}
                  target={target}
                  onIcon={setIcon}
                  onError={onError}
                />
              </Suspense>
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

let cachedShortcuts: Promise<string[]> | null = null;

function ShortcutField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [names, setNames] = useState<string[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    cachedShortcuts ??= api.shortcuts().catch(() => {
      cachedShortcuts = null;
      return [];
    });
    let live = true;
    void cachedShortcuts.then((loaded) => live && setNames(loaded));
    return () => {
      live = false;
    };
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
                <CommandEmpty>{t.noShortcuts}</CommandEmpty>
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
