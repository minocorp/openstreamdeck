import {
  LightningIcon,
  PlayPauseIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SpeakerHighIcon,
  SpeakerLowIcon,
  SpeakerSlashIcon,
  XIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { Hint } from "@/features/inspector/Inspector";
import { OpenField } from "@/features/inspector/OpenField";
import { ShellRunDrawer, type Run } from "@/features/inspector/ShellRunDrawer";
import { HotkeyField } from "@/features/pickers/HotkeyField";
import type { Action } from "@/generated/Action";
import type { InstalledApp } from "@/generated/InstalledApp";
import type { MediaKey } from "@/generated/MediaKey";
import type { Platform } from "@/generated/Platform";
import { MAX_WAIT_SECONDS, waitMilliseconds } from "@/lib/actions";
import { api, describe } from "@/lib/api";
import { shortPath } from "@/lib/apps";
import { t } from "@/lib/i18n";
import { Button as UIButton } from "@/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/ui/command";
import { Input } from "@/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { Textarea } from "@/ui/textarea";

const MEDIA_TILES: { key: MediaKey; icon: typeof PlayPauseIcon }[] = [
  { key: "previous_track", icon: SkipBackIcon },
  { key: "play_pause", icon: PlayPauseIcon },
  { key: "next_track", icon: SkipForwardIcon },
  { key: "volume_down", icon: SpeakerLowIcon },
  { key: "volume_up", icon: SpeakerHighIcon },
  { key: "mute", icon: SpeakerSlashIcon },
];

// The controls of one action, whether it is a key's or a step's. Steps have their own list.
export function ActionFields({
  action,
  platform,
  installed,
  autoFocus = false,
  run,
  merge,
  onChange,
  onError,
}: {
  action: Action;
  platform: Platform;
  installed: InstalledApp[];
  autoFocus?: boolean;
  run?: Run;
  merge: string;
  onChange: (action: Action, merge?: string, app?: InstalledApp) => void;
  onError: (message: string) => void;
}) {
  const pick = async (kind: "target" | "folder") => {
    try {
      return (await api.pick(kind)).path;
    } catch (failure) {
      onError(describe(failure));
      return null;
    }
  };

  switch (action.type) {
    case "hotkey":
      return (
        <HotkeyField
          value={action.keys}
          platform={platform}
          record={autoFocus}
          onCommit={(keys) => onChange({ type: "hotkey", keys }, merge)}
        />
      );
    case "open":
      return (
        <OpenField
          target={action.target}
          platform={platform}
          installed={installed}
          autoFocus={autoFocus}
          onChange={(target) => onChange({ type: "open", target }, merge)}
          onPickApp={(app) => onChange({ type: "open", target: app.path }, undefined, app)}
          onPick={(kind) => void pick(kind).then((target) => target && onChange({ type: "open", target }))}
        />
      );
    case "media":
      return (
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
                onClick={() => onChange({ type: "media", key })}
              >
                <TileIcon weight={selected ? "fill" : "regular"} className="size-4" />
                <span className="max-w-full truncate px-0.5">{t.mediaShort[key]}</span>
              </button>
            );
          })}
        </div>
      );
    case "shell":
      return (
        <div className="overflow-hidden rounded-lg border border-input bg-code transition-shadow focus-within:border-focus focus-within:ring-2 focus-within:ring-focus-soft">
          <div className="flex h-7 items-center justify-between gap-1 border-b px-2.5 text-xs text-faint">
            <span className="font-mono">{platform === "windows" ? "pwsh" : "zsh"}</span>
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                title={action.working_directory ?? t.homeFolder}
                className="max-w-40 cursor-default truncate rounded-sm bg-secondary px-1.5 py-0.5 font-mono text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45"
                onClick={() => void pick("folder").then((path) => path && onChange({ ...action, working_directory: path }))}
              >
                {shortPath(action.working_directory)}
              </button>
              {action.working_directory && (
                <button
                  type="button"
                  aria-label={t.resetFolder}
                  title={t.resetFolder}
                  className="grid size-4.5 shrink-0 cursor-default place-items-center rounded-sm text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45"
                  onClick={() => onChange({ ...action, working_directory: undefined })}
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
            autoFocus={autoFocus}
            onChange={(event) => onChange({ ...action, command: event.target.value }, merge)}
          />
          {run && <ShellRunDrawer run={run} />}
        </div>
      );
    case "text":
      return (
        <div className="grid gap-1.5">
          <Textarea
            className="min-h-24"
            aria-label={t.actions.text}
            placeholder={t.textPlaceholder}
            value={action.text}
            autoFocus={autoFocus}
            onChange={(event) => onChange({ type: "text", text: event.target.value }, merge)}
          />
          <span className="text-xs text-faint tabular-nums">{t.characters(action.text.length)}</span>
        </div>
      );
    case "macos_shortcut":
      return <ShortcutField value={action.name} onChange={(name) => onChange({ type: "macos_shortcut", name }, merge)} />;
    case "mic_mute":
      return <Hint className="text-xs">{t.micNote}</Hint>;
    case "wait":
      return <WaitField milliseconds={action.milliseconds} onChange={(milliseconds) => onChange({ type: "wait", milliseconds }, merge)} />;
    case "steps":
      return null;
  }
}

function WaitField({ milliseconds, onChange }: { milliseconds: number; onChange: (milliseconds: number) => void }) {
  const [draft, setDraft] = useState(String(milliseconds / 1000));
  useEffect(() => {
    setDraft((current) => (waitMilliseconds(current) === milliseconds ? current : String(milliseconds / 1000)));
  }, [milliseconds]);
  const valid = waitMilliseconds(draft) !== null;

  return (
    <div className="grid gap-1">
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <Input
          type="number"
          inputMode="decimal"
          className="w-20 tabular-nums"
          min={0}
          max={MAX_WAIT_SECONDS}
          step={0.5}
          value={draft}
          aria-invalid={!valid}
          onChange={(event) => {
            setDraft(event.target.value);
            const next = waitMilliseconds(event.target.value);
            if (next !== null) onChange(next);
          }}
          onBlur={() => setDraft(String(milliseconds / 1000))}
        />
        {t.secondsLabel}
      </label>
      {!valid && <p className="text-xs text-destructive">{t.waitRange(MAX_WAIT_SECONDS)}</p>}
    </div>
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
