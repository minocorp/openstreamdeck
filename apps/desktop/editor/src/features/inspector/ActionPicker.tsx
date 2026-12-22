import {
  ArrowSquareOutIcon,
  CameraIcon,
  FolderIcon,
  GlobeIcon,
  KeyboardIcon,
  LightningIcon,
  LockIcon,
  PlayIcon,
  PlusIcon,
  SpeakerSlashIcon,
  TerminalWindowIcon,
  TextTIcon,
} from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { Hint, Inspector, InspectorBody, InspectorHeader, Section } from "@/features/inspector/Inspector";
import { AppIcon } from "@/features/pickers/AppIcon";
import type { Platform } from "@/generated/Platform";
import { api } from "@/lib/api";
import { fileName, makeAppKey, makeOpenKey, useInstalledApps } from "@/lib/apps";
import { t } from "@/lib/i18n";
import type { NewButton } from "@/lib/model";
import { Input } from "@/ui/input";

export type Pending = "hotkey" | "url";
export type NewKey = { key: NewButton; pending?: Pending };
export type Choice = NewKey | (() => Promise<NewKey | null>);

export function ActionPicker({
  platform,
  onChoose,
  onCancel,
}: {
  platform: Platform;
  onChoose: (choice: Choice) => void;
  onCancel: () => void;
}) {
  const apps = useInstalledApps();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  const pick = (kind: "target" | "folder"): Choice => async () => {
    const { path } = await api.pick(kind);
    return path ? { key: makeOpenKey(path, kind === "folder" ? fileName(path) : "") } : null;
  };

  const actions: { id: string; label: string; icon: typeof KeyboardIcon; choice: Choice }[] = useMemo(() => {
    const base: { id: string; label: string; icon: typeof KeyboardIcon; choice: Choice }[] = [
      { id: "hotkey", label: t.actionCards.hotkey, icon: KeyboardIcon, choice: { key: { title: "" }, pending: "hotkey" } },
      { id: "open", label: t.actionCards.open, icon: ArrowSquareOutIcon, choice: pick("target") },
      {
        id: "media",
        label: t.actionCards.media,
        icon: PlayIcon,
        choice: { key: { title: t.media.play_pause, action: { type: "media", key: "play_pause" }, icon: { type: "builtin", name: "play" } } },
      },
      {
        id: "shell",
        label: t.actionCards.shell,
        icon: TerminalWindowIcon,
        choice: { key: { title: "", action: { type: "shell", command: "" }, icon: { type: "builtin", name: "terminal-window" } } },
      },
      { id: "text", label: t.actionCards.text, icon: TextTIcon, choice: { key: { title: "", action: { type: "text", text: "" } } } },
      { id: "folder", label: t.actionCards.folder, icon: FolderIcon, choice: { key: { title: t.actions.folder, folder: { pages: [{ buttons: [] }] } } } },
    ];
    if (platform === "macos") {
      base.push({
        id: "shortcut",
        label: t.actionCards.macos_shortcut,
        icon: LightningIcon,
        choice: { key: { title: "", action: { type: "macos_shortcut", name: "" }, icon: { type: "builtin", name: "lightning" } } },
      });
    }
    base.push({
      id: "web",
      label: t.actionCards.web,
      icon: GlobeIcon,
      choice: { key: { title: "", action: { type: "open", target: "" }, icon: { type: "builtin", name: "globe" } }, pending: "url" },
    });
    return base;
  }, [platform]);

  const recipes: { id: string; label: string; icon: typeof CameraIcon; choice: Choice }[] = useMemo(
    () => [
      {
        id: "screenshot",
        label: t.recipeScreenshot,
        icon: CameraIcon,
        choice: {
          key: {
            title: t.recipeScreenshot,
            action: { type: "hotkey", keys: platform === "windows" ? "win+shift+s" : "cmd+shift+4" },
            icon: { type: "builtin", name: "camera" },
            background_color: "#2E75CB",
          },
        },
      },
      {
        id: "mute",
        label: t.recipeMute,
        icon: SpeakerSlashIcon,
        choice: {
          key: {
            title: t.recipeMute,
            action: { type: "media", key: "mute" },
            icon: { type: "builtin", name: "speaker-slash" },
            background_color: "#C35047",
          },
        },
      },
      {
        id: "lock",
        label: t.recipeLockScreen,
        icon: LockIcon,
        choice: {
          key: {
            title: t.recipeLockScreen,
            action: { type: "hotkey", keys: platform === "windows" ? "win+l" : "cmd+ctrl+q" },
            icon: { type: "builtin", name: "lock" },
          },
        },
      },
    ],
    [platform],
  );

  const filteredActions = useMemo(() => (needle ? actions.filter((item) => item.label.toLowerCase().includes(needle)) : actions), [actions, needle]);
  const filteredRecipes = useMemo(() => (needle ? recipes.filter((item) => item.label.toLowerCase().includes(needle)) : recipes), [recipes, needle]);
  const filteredApps = useMemo(
    () => (needle ? apps.filter((app) => app.name.toLowerCase().includes(needle) || app.bundle_id.toLowerCase().includes(needle)) : apps),
    [apps, needle],
  );

  const firstChoice: Choice | null =
    filteredActions[0]?.choice ??
    filteredRecipes[0]?.choice ??
    (filteredApps[0] ? { key: makeAppKey(filteredApps[0]) } : null);
  const noMatches = filteredActions.length === 0 && filteredRecipes.length === 0 && filteredApps.length === 0;

  return (
    <Inspector>
      <InspectorHeader>
        <span className="grid size-6 shrink-0 place-items-center rounded-[22.37%] bg-key text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.14)]">
          <PlusIcon className="size-3.5" />
        </span>
        <span className="text-base font-semibold tracking-[-0.01em]">{t.addKey}</span>
      </InspectorHeader>

      <InspectorBody>
        <Input
          type="search"
          autoFocus
          placeholder={t.searchActions}
          aria-label={t.searchActions}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              if (query) {
                setQuery("");
              } else {
                onCancel();
              }
            } else if (event.key === "Enter" && needle && firstChoice) {
              event.preventDefault();
              onChoose(firstChoice);
            }
          }}
        />

        {noMatches && <Hint className="py-2 text-center text-xs">{t.noActions}</Hint>}

        {filteredActions.length > 0 && (
          <Section title={t.action}>
            <div className="grid grid-cols-2 gap-1.5">
              {filteredActions.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="flex h-9 cursor-default items-center gap-2 rounded-lg border bg-field px-2.5 text-left text-sm font-medium text-foreground shadow-control transition-colors outline-none hover:border-input-hover hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45"
                    onClick={() => onChoose(item.choice)}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </Section>
        )}

        {filteredRecipes.length > 0 && (
          <Section title={t.recipes} separated>
            <div className="grid gap-0.5">
              {filteredRecipes.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="flex h-8 w-full cursor-default items-center gap-2.5 rounded-md px-2 text-left text-sm text-foreground transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45"
                    onClick={() => onChoose(item.choice)}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </Section>
        )}

        {filteredApps.length > 0 && (
          <Section
            title={t.apps}
            separated
            accessory={
              <span className="text-xs text-faint tabular-nums">
                {needle ? `${filteredApps.length} / ${apps.length}` : apps.length}
              </span>
            }
          >
            <div className="grid gap-0.5">
              {filteredApps.map((app) => (
                <button
                  key={app.path}
                  type="button"
                  className="flex h-8 w-full cursor-default items-center gap-2.5 rounded-md px-2 text-left text-sm text-foreground transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45"
                  onClick={() => onChoose({ key: makeAppKey(app) })}
                >
                  <AppIcon path={app.path} className="size-4" />
                  <span className="min-w-0 truncate">{app.name}</span>
                </button>
              ))}
            </div>
          </Section>
        )}
      </InspectorBody>
    </Inspector>
  );
}
