import {
  FolderIcon,
  FolderOpenIcon,
  GlobeIcon,
  KeyboardIcon,
  LightningIcon,
  PlayPauseIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SpeakerHighIcon,
  SpeakerLowIcon,
  SpeakerSlashIcon,
  SquareIcon,
  TerminalWindowIcon,
  TextTIcon,
} from "@phosphor-icons/react";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { AppIcon, appName, fileName, isAppPath, useInstalledApps } from "./apps";
import type { MediaKey } from "./generated/MediaKey";
import type { Platform } from "./generated/Platform";
import { t } from "./i18n";
import type { NewButton } from "./model";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";

export type Pending = "hotkey" | "url";
export type NewKey = { key: NewButton; pending?: Pending };
export type Choice = NewKey | (() => Promise<NewKey | null>);

const MEDIA: { key: MediaKey; icon: ReactNode; glyph: string }[] = [
  { key: "play_pause", icon: <PlayPauseIcon />, glyph: "play-pause" },
  { key: "previous_track", icon: <SkipBackIcon />, glyph: "skip-back" },
  { key: "next_track", icon: <SkipForwardIcon />, glyph: "skip-forward" },
  { key: "volume_down", icon: <SpeakerLowIcon />, glyph: "speaker-low" },
  { key: "volume_up", icon: <SpeakerHighIcon />, glyph: "speaker-high" },
  { key: "mute", icon: <SpeakerSlashIcon />, glyph: "speaker-slash" },
];

export function openKey(path: string, name = appName(path), useAppIcon = isAppPath(path)): NewKey {
  return { key: { title: name, action: { type: "open", target: path }, ...(useAppIcon ? { icon: { type: "app_icon" } } : {}) } };
}

async function openPicked(kind: "target" | "folder"): Promise<NewKey | null> {
  const { path } = await api.pick(kind);
  return path ? openKey(path, appName(path) || (kind === "folder" ? fileName(path) : ""), isAppPath(path)) : null;
}

// What an empty slot offers: choosing fills in the action, and the icon and name where it can.
export function ActionPicker({ platform, onChoose }: { platform: Platform; onChoose: (choice: Choice) => void }) {
  const apps = useInstalledApps();
  const [shortcuts, setShortcuts] = useState<string[]>([]);
  useEffect(() => {
    if (platform !== "macos") return;
    api.shortcuts().then(setShortcuts, () => setShortcuts([]));
  }, [platform]);
  const item = (label: string, icon: ReactNode, choice: Choice, value = label) => (
    <CommandItem key={value} value={value} onSelect={() => onChoose(choice)}>
      {icon}
      <span className="truncate">{label}</span>
    </CommandItem>
  );
  return (
    <Command>
      <CommandInput placeholder={t.searchActions} autoFocus />
      <CommandList className="mt-1">
        <CommandEmpty>{t.noActions}</CommandEmpty>
        <CommandGroup heading={t.action}>
          {item(t.actions.hotkey, <KeyboardIcon />, { key: { title: "" }, pending: "hotkey" })}
          {item(t.actions.text, <TextTIcon />, { key: { title: "", action: { type: "text", text: "" } } })}
          {item(t.actions.shell, <TerminalWindowIcon />, { key: { title: "", action: { type: "shell", command: "" } } })}
          {item(t.openWeb, <GlobeIcon />, { key: { title: "", icon: { type: "builtin", name: "globe" }, action: { type: "open", target: "" } }, pending: "url" })}
          {item(t.actions.folder, <FolderIcon />, { key: { title: "", folder: { pages: [{ buttons: [] }] } } })}
          {item(t.blankKey, <SquareIcon />, { key: { title: "" } })}
        </CommandGroup>
        <CommandGroup heading={t.apps}>
          {apps.map((app) => item(app.name, <AppIcon path={app.path} />, openKey(app.path, app.name, true), app.name + " " + app.path))}
          {item(t.otherItem, <FolderOpenIcon />, () => openPicked("target"))}
          {platform === "windows" && item(t.otherFolder, <FolderOpenIcon />, () => openPicked("folder"))}
        </CommandGroup>
        <CommandGroup heading={t.actions.media}>
          {MEDIA.map((media) =>
            item(t.media[media.key], media.icon, { key: { title: "", icon: { type: "builtin", name: media.glyph }, action: { type: "media", key: media.key } } }),
          )}
        </CommandGroup>
        {shortcuts.length > 0 && (
          <CommandGroup heading={t.actions.macos_shortcut}>
            {shortcuts.map((name) => item(name, <LightningIcon />, { key: { title: name, action: { type: "macos_shortcut", name } } }, "shortcut " + name))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}
