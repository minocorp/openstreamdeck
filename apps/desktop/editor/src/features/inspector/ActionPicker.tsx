import { CameraIcon, GlobeIcon, LockIcon, MicrophoneIcon, PlusIcon, SpeakerSlashIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { ACTION_ICONS, offeredKinds } from "@/features/inspector/actionIcons";
import { Hint, Inspector, InspectorBody, InspectorHeader, Section } from "@/features/inspector/Inspector";
import { AppIcon } from "@/features/pickers/AppIcon";
import type { Platform } from "@/generated/Platform";
import { emptyAction, type ActionKind } from "@/lib/actions";
import { api } from "@/lib/api";
import { makeAppKey, makeOpenKey, useInstalledApps } from "@/lib/apps";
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

  const actions: { id: string; label: string; icon: typeof CameraIcon; choice: Choice }[] = useMemo(() => {
    const open: Choice = async () => {
      const { path } = await api.pick("target");
      return path ? { key: makeOpenKey(path) } : null;
    };
    const choose = (kind: ActionKind | "folder"): Choice => {
      if (kind === "hotkey") return { key: { title: "" }, pending: "hotkey" };
      if (kind === "open") return open;
      if (kind === "folder") return { key: { title: "", folder: { pages: [{ buttons: [] }] } } };
      return { key: { title: "", action: emptyAction(kind) } };
    };
    return [
      ...[...offeredKinds(platform), "steps" as const, "folder" as const].map((kind) => ({
        id: kind,
        label: t.actions[kind],
        icon: ACTION_ICONS[kind],
        choice: choose(kind),
      })),
      { id: "web", label: t.webPage, icon: GlobeIcon, choice: { key: { title: "", action: emptyAction("open") }, pending: "url" as const } },
    ];
  }, [platform]);

  const recipes: { id: string; label: string; note?: string; icon: typeof CameraIcon; choice: Choice }[] = useMemo(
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
        id: "mic",
        label: t.actions.mic_mute,
        note: t.micNote,
        icon: MicrophoneIcon,
        choice: { key: { title: "", action: { type: "mic_mute" } } },
      },
      {
        id: "mute",
        label: t.recipeMute,
        icon: SpeakerSlashIcon,
        choice: { key: { title: "", action: { type: "media", key: "mute" }, background_color: "#C35047" } },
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
                    className="flex min-h-9 cursor-default items-center gap-2 rounded-lg border py-1 bg-field px-2.5 text-left text-sm font-medium text-foreground shadow-control transition-colors outline-none hover:border-input-hover hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45"
                    onClick={() => onChoose(item.choice)}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 leading-tight">{item.label}</span>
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
                    className="flex min-h-8 w-full cursor-default items-center gap-2.5 rounded-md px-2 py-1 text-left text-sm text-foreground transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45"
                    onClick={() => onChoose(item.choice)}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="grid min-w-0">
                      <span className="truncate">{item.label}</span>
                      {item.note && <span className="text-xs text-faint">{item.note}</span>}
                    </span>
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
