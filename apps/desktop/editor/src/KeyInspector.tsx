import { CheckIcon, PlayIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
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
import { IconPicker } from "./IconPicker";
import { Footer, Hint, Inspector, Section, SelectField, TitleField } from "./Inspector";
import { countButtons, updateButton } from "./model";
import { PALETTE } from "./palette";
import { shortcutBadge } from "./platform";
import { Button as UIButton, buttonVariants } from "./ui/button";
import { fieldClass, Input } from "./ui/input";
import { Kbd } from "./ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Swatch, SwatchGroup } from "./ui/swatch";
import { Tabs, TabsList, TabsPanel, TabsTab } from "./ui/tabs";
import { Textarea } from "./ui/textarea";

type ActionKind = keyof typeof t.actions;
export type Run = { id: string; status: "running" | "ok" | "failed"; message?: string };

const MEDIA_KEYS: MediaKey[] = ["play_pause", "previous_track", "next_track", "volume_down", "volume_up", "mute"];
const ACTION_KINDS: ActionKind[] = ["none", "hotkey", "open", "text", "media", "macos_shortcut", "shell", "folder"];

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

export function KeyInspector(props: {
  button: Button;
  preview: Preview | undefined;
  platform: Platform;
  fresh: boolean;
  pending: Pending | undefined;
  run: Run | undefined;
  change: Change;
  onRun: () => void;
  onOpenFolder: (id: string) => void;
  onDelete: () => void;
  onError: (message: string) => void;
}) {
  const { button, platform, change, fresh, onError } = props;
  const installed = useInstalledApps();
  const [actionKind, setActionKind] = useState<ActionKind>(props.pending === "hotkey" ? "hotkey" : button.folder ? "folder" : (button.action?.type ?? "none"));
  const edit = (update: (button: Button) => Button, merge?: string) => change((config) => updateButton(config, button.id, update), merge);
  const setAction = (action: Action | undefined, merge?: string) => edit((current) => ({ ...current, action }), merge);
  const setIcon = (icon: Icon | undefined) => edit((current) => ({ ...current, icon }));

  const chooseAction = (kind: ActionKind) => {
    setActionKind(kind);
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
  const actionKinds = ACTION_KINDS.filter((kind) => kind !== "macos_shortcut" || platform === "macos" || actionKind === "macos_shortcut");
  const runnable = action !== undefined && !button.folder;
  const custom = button.background_color !== undefined && !PALETTE.some((swatch) => swatch.hex === button.background_color);
  return (
    <Inspector>
      <TitleField
        data-title-field=""
        aria-label={t.name}
        placeholder={t.untitled}
        value={button.title}
        autoFocus={fresh && actionKind === "none" && !button.folder}
        onChange={(event) => edit((current) => ({ ...current, title: event.target.value }), "title:" + button.id)}
      />

      <Section
        title={t.action}
        accessory={
          runnable && (
            <UIButton variant="ghost" size="sm" className="-mr-2 text-muted-foreground" disabled={props.run?.status === "running"} onClick={props.onRun}>
              <PlayIcon weight="fill" className="size-3" />
              {t.run}
              <Kbd>{shortcutBadge(platform, "run")}</Kbd>
            </UIButton>
          )
        }
      >
        <SelectField
          label={t.action}
          value={actionKind}
          options={actionKinds.map((kind) => ({ value: kind, label: t.actions[kind] }))}
          onChange={chooseAction}
        />
        {actionKind === "hotkey" && (
          <HotkeyField
            value={action?.type === "hotkey" ? action.keys : ""}
            platform={platform}
            record={fresh && props.pending === "hotkey"}
            onCommit={(keys) => setAction({ type: "hotkey", keys }, "hotkey:" + button.id)}
          />
        )}
        {actionKind === "open" && action?.type === "open" && (
          <OpenField
            target={action.target}
            platform={platform}
            installed={installed}
            autoFocus={fresh && props.pending === "url"}
            onChange={(target) => setAction({ type: "open", target }, "open:" + button.id)}
            onPick={(kind) => void pickTarget(kind)}
          />
        )}
        {actionKind === "text" && action?.type === "text" && (
          <Textarea
            aria-label={t.actions.text}
            placeholder={t.textPlaceholder}
            value={action.text}
            autoFocus={fresh}
            onChange={(event) => setAction({ type: "text", text: event.target.value }, "text:" + button.id)}
          />
        )}
        {actionKind === "media" && action?.type === "media" && (
          <SelectField
            label={t.actions.media}
            value={action.key}
            options={MEDIA_KEYS.map((key) => ({ value: key, label: t.media[key] }))}
            onChange={(key) => setAction({ type: "media", key })}
          />
        )}
        {actionKind === "macos_shortcut" && action?.type === "macos_shortcut" && (
          <ShortcutField value={action.name} onChange={(name) => setAction({ type: "macos_shortcut", name }, "shortcut:" + button.id)} />
        )}
        {actionKind === "shell" && action?.type === "shell" && (
          <>
            <Textarea
              className="font-mono text-sm"
              aria-label={t.command}
              placeholder="make deploy"
              spellCheck={false}
              value={action.command}
              autoFocus={fresh}
              onChange={(event) => setAction({ ...action, command: event.target.value }, "shell:" + button.id)}
            />
            <div className="flex gap-1.5">
              <Input
                className="font-mono text-sm"
                aria-label={t.workingFolder}
                placeholder={t.workingFolder + ": " + t.homeFolder}
                value={action.working_directory ?? ""}
                spellCheck={false}
                onChange={(event) => setAction({ ...action, working_directory: event.target.value || undefined }, "cwd:" + button.id)}
              />
              <UIButton onClick={() => void pick("folder").then((path) => path && setAction({ ...action, working_directory: path }))}>{t.choose}</UIButton>
            </div>
          </>
        )}
        {actionKind === "folder" && button.folder && (
          <div className="flex items-center justify-between">
            <Hint>{t.keysInside(countButtons(button))}</Hint>
            <UIButton size="sm" onClick={() => props.onOpenFolder(button.id)}>
              {t.openFolder}
            </UIButton>
          </div>
        )}
        {props.run && <RunResult run={props.run} />}
      </Section>

      <Section title={t.image}>
        <ImageField button={button} preview={props.preview} onIcon={setIcon} onError={onError} />
        {button.icon?.type === "image" && (
          <SelectField
            label={t.imageLayout}
            value={button.icon.fill ? "fill" : "icon"}
            options={[
              { value: "fill", label: t.fillKey },
              { value: "icon", label: t.centerIcon },
            ]}
            onChange={(layout) => button.icon?.type === "image" && setIcon({ ...button.icon, fill: layout === "fill" })}
          />
        )}
      </Section>

      <Section title={t.background}>
        {props.preview?.covers ? (
          <Hint>{t.coversBackground}</Hint>
        ) : (
          <>
            <SwatchGroup
              className="gap-1.5"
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
                  "relative grid size-5 place-items-center rounded-full border border-dashed border-input text-faint has-focus-visible:ring-2 has-focus-visible:ring-ring/40",
                  custom && "border-none ring-2 ring-ring ring-offset-2 ring-offset-background",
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
            {custom && prefersDarkGlyph(button.background_color) && <Hint>{t.darkGlyph}</Hint>}
          </>
        )}
      </Section>

      <Footer>
        <UIButton variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={props.onDelete}>
          {t.deleteKey}
          <Kbd>{shortcutBadge(platform, "delete")}</Kbd>
        </UIButton>
      </Footer>
    </Inspector>
  );
}

function RunResult({ run }: { run: Run }) {
  if (run.status === "running") return <Hint>{t.run}…</Hint>;
  if (run.status === "ok")
    return (
      <p role="status" className="flex items-center gap-1 text-sm text-muted-foreground">
        <CheckIcon weight="bold" className="size-3.5" />
        {t.ran}
      </p>
    );
  return (
    <p role="alert" className="text-sm text-destructive">
      {run.message}
    </p>
  );
}

// A picked app or file shows as its icon and name; a URL or a path being typed stays a text field.
function OpenField({
  target,
  platform,
  installed,
  autoFocus,
  onChange,
  onPick,
}: {
  target: string;
  platform: Platform;
  installed: InstalledApp[];
  autoFocus: boolean;
  onChange: (target: string) => void;
  onPick: (kind: "target" | "folder") => void;
}) {
  const [typing, setTyping] = useState(false);
  if (target !== "" && !isUrl(target) && !typing) {
    return (
      <div className="flex gap-1.5">
        <div className={cn(fieldClass, "flex h-7 items-center gap-2 pr-0.5 pl-2")} title={target}>
          <AppIcon path={target} />
          <span className="min-w-0 flex-1 truncate">{displayName(target, installed)}</span>
          <UIButton
            variant="ghost"
            size="icon-sm"
            className="size-6"
            aria-label={t.clear}
            onClick={() => {
              setTyping(true);
              onChange("");
            }}
          >
            <XIcon className="size-3" />
          </UIButton>
        </div>
        <UIButton onClick={() => onPick("target")}>{t.change}</UIButton>
      </div>
    );
  }
  return (
    <div className="grid gap-1.5">
      <div className="flex gap-1.5">
        <Input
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
        <UIButton onClick={() => onPick("target")}>{t.choose}</UIButton>
      </div>
      {platform === "windows" && (
        <button
          type="button"
          className="w-fit rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
          onClick={() => onPick("folder")}
        >
          {t.chooseFolder}
        </button>
      )}
    </div>
  );
}

function imageLabel(icon: Icon | undefined): string {
  switch (icon?.type) {
    case undefined:
      return t.none;
    case "builtin":
      return icon.name;
    case "emoji":
      return icon.value;
    case "image":
      // Uploads are stored under a hash; only files picked in place have a name worth showing.
      return icon.path.startsWith("images/") ? t.uploadedImage : fileName(icon.path);
    case "app_icon":
      return t.appIcon;
  }
}

// The current image and a "Change" button that opens every way to set one.
function ImageField({ button, preview, onIcon, onError }: { button: Button; preview: Preview | undefined; onIcon: (icon: Icon | undefined) => void; onError: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const icon = button.icon;
  const target = button.action?.type === "open" ? button.action.target : "";
  const set = (next: Icon | undefined) => {
    onIcon(next);
    setOpen(false);
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      // Photos cover the key; pictures with transparent parts are icons.
      const { path, opaque } = await api.upload(file);
      set({ type: "image", path, fill: opaque });
    } catch (failure) {
      onError(describe(failure));
    }
  };
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn("relative size-10 shrink-0 overflow-hidden rounded-[22%] bg-key", prefersDarkGlyph(button.background_color) ? "text-black" : "text-white")}
        style={button.background_color ? { background: button.background_color } : undefined}
      >
        {preview && (
          <img
            className={preview.covers ? "absolute inset-0 size-full object-cover" : "absolute inset-[14%] size-[72%] object-contain"}
            src={imageUrl(preview.id)}
            alt=""
            draggable={false}
          />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{imageLabel(icon)}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={<UIButton size="sm" />}>{t.change}</PopoverTrigger>
        <PopoverContent side="left" align="start" sideOffset={16} className="w-80 p-2">
          <Tabs defaultValue={icon?.type ?? "builtin"}>
            <TabsList>
              <TabsTab value="builtin">{t.icon}</TabsTab>
              <TabsTab value="emoji">{t.emoji}</TabsTab>
              <TabsTab value="image">{t.picture}</TabsTab>
              <TabsTab value="app_icon" disabled={!opensFile(button)}>
                {t.appIcon}
              </TabsTab>
            </TabsList>
            <TabsPanel value="builtin">
              <IconPicker button={button} onPick={(name) => set({ type: "builtin", name })} />
            </TabsPanel>
            <TabsPanel value="emoji">
              <Input
                autoFocus
                className="h-10 w-16 text-center text-2xl"
                aria-label={t.emoji}
                placeholder="🚀"
                defaultValue={icon?.type === "emoji" ? icon.value : ""}
                onChange={(event) => onIcon(event.target.value ? { type: "emoji", value: event.target.value } : undefined)}
                onKeyDown={(event) => event.key === "Enter" && setOpen(false)}
              />
            </TabsPanel>
            <TabsPanel value="image">
              <label className={buttonVariants({ className: "w-fit cursor-default has-focus-visible:ring-2 has-focus-visible:ring-ring/40" })}>
                <input type="file" accept="image/*" className="sr-only" onChange={(event) => void upload(event.target.files?.[0])} />
                {t.chooseFile}
              </label>
            </TabsPanel>
            <TabsPanel value="app_icon" className="flex items-center gap-3">
              {target && <AppIcon path={target} className="size-10" />}
              <UIButton onClick={() => set({ type: "app_icon" })}>{t.useAppIcon}</UIButton>
            </TabsPanel>
          </Tabs>
          {icon && (
            <div className="mt-2 border-t pt-1.5">
              <UIButton variant="ghost" size="sm" className="text-muted-foreground" onClick={() => set(undefined)}>
                {t.removeImage}
              </UIButton>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function ShortcutField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    api.shortcuts().then(setNames, () => setNames([]));
  }, []);
  return (
    <>
      <Input list="shortcut-names" aria-label={t.actions.macos_shortcut} placeholder={t.shortcutPlaceholder} value={value} onChange={(event) => onChange(event.target.value)} />
      <datalist id="shortcut-names">
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  );
}
