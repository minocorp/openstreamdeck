import { DotsThreeIcon, PlayIcon, PlusIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { lazy, Suspense, useEffect, useState } from "react";
import { KeyFace } from "@/features/deck/KeyFace";
import { ActionFields } from "@/features/inspector/ActionFields";
import { ACTION_ICONS, offeredKinds } from "@/features/inspector/actionIcons";
import type { Pending } from "@/features/inspector/ActionPicker";
import { ColorSwatches } from "@/features/inspector/ColorSwatches";
import { Hint, Inspector, InspectorBody, InspectorHeader, Section, TitleField } from "@/features/inspector/Inspector";
import { RunResult, type Run } from "@/features/inspector/ShellRunDrawer";
import { StepsEditor } from "@/features/inspector/StepsEditor";
import type { Action } from "@/generated/Action";
import type { Button } from "@/generated/Button";
import type { InstalledApp } from "@/generated/InstalledApp";
import type { Platform } from "@/generated/Platform";
import type { Preview } from "@/generated/Preview";
import { emptyAction, type ActionKind } from "@/lib/actions";
import { displayName, isUrl, useInstalledApps } from "@/lib/apps";
import type { Change } from "@/lib/document";
import { faceOf, follows, withAction, withIcon, withTitle } from "@/lib/face";
import { t } from "@/lib/i18n";
import { countButtons, updateButton } from "@/lib/model";
import { shortcutBadge } from "@/lib/platform";
import { Button as UIButton } from "@/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";

const VisualPicker = lazy(() =>
  import("@/features/pickers/VisualPicker").then((mod) => ({ default: mod.VisualPicker })),
);

type Kind = ActionKind | "folder" | "none";

function opensFile(button: Button): boolean {
  return button.action?.type === "open" && button.action.target !== "" && !isUrl(button.action.target);
}

function visualSummary(button: Button, installed: InstalledApp[]): string {
  if (follows(button)) return button.action || button.folder ? t.automatic : t.removeImage;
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
  const actualKind: Kind = button.folder ? "folder" : (button.action?.type ?? "none");
  const [pendingHotkey, setPendingHotkey] = useState(props.pending === "hotkey" && actualKind === "none");
  const actionKind: Kind = actualKind === "none" && pendingHotkey ? "hotkey" : actualKind;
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

  const edit = (update: (button: Button) => Button, merge?: string) =>
    change((config) => updateButton(config, button.id, update), merge);
  const setAction = (action: Action, merge?: string, app?: InstalledApp) =>
    edit((current) => withAction(current, action, installed, app), merge);

  const chooseAction = (kind: Kind) => {
    setPickingAction(kind === "none");
    if (kind === actionKind) return;
    setPendingHotkey(kind === "hotkey");
    edit((current) => {
      const action =
        kind === "none" || kind === "hotkey" || kind === "folder"
          ? undefined
          : kind === "steps"
            ? // What the key did becomes the first step.
              { type: "steps" as const, steps: current.action ? [current.action] : [] }
            : emptyAction(kind);
      const folder = kind === "folder" ? (current.folder ?? { pages: [{ buttons: [] }] }) : undefined;
      return { ...withAction(current, action, installed), folder };
    });
  };

  const action: Action | undefined = actionKind === "hotkey" ? (button.action ?? { type: "hotkey", keys: "" }) : button.action;
  const runnable = button.action !== undefined && !button.folder;
  const face = faceOf(button, props.preview);
  const target = button.action?.type === "open" ? button.action.target : "";
  const cards: (ActionKind | "folder")[] = [...offeredKinds(platform), "steps", "folder"];
  if (actionKind === "macos_shortcut" && platform !== "macos") cards.push("macos_shortcut");
  const ActiveActionIcon = actionKind === "none" ? PlusIcon : ACTION_ICONS[actionKind];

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
            className="truncate"
            placeholder={face.title || t.untitled}
            value={button.title}
            autoFocus={fresh && actionKind === "none" && !button.folder}
            onChange={(event) => edit((current) => withTitle(current, event.target.value, props.preview), "title:" + button.id)}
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
                {cards.map((kind) => {
                  const Icon = ACTION_ICONS[kind];
                  const active = actionKind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      className={cn(
                        "flex min-h-9 cursor-default items-center gap-2 rounded-lg border px-2.5 py-1 text-left text-sm font-medium shadow-control transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus/45",
                        active ? "border-focus bg-focus-soft text-focus" : "bg-field text-foreground hover:border-input-hover hover:bg-secondary",
                      )}
                      onClick={() => chooseAction(kind)}
                    >
                      <Icon className={cn("size-4 shrink-0", !active && "text-muted-foreground")} />
                      <span className="min-w-0 leading-tight">{t.actions[kind]}</span>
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

              {action?.type === "steps" ? (
                <StepsEditor
                  steps={action.steps}
                  platform={platform}
                  installed={installed}
                  merge={"step:" + button.id}
                  onChange={(steps, merge) => setAction({ type: "steps", steps }, merge)}
                  onError={onError}
                />
              ) : (
                action && (
                  <ActionFields
                    key={action.type}
                    action={action}
                    platform={platform}
                    installed={installed}
                    autoFocus={fresh && (action.type !== "hotkey" || props.pending === "hotkey")}
                    run={props.run}
                    merge={action.type + ":" + button.id}
                    onChange={setAction}
                    onError={onError}
                  />
                )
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
          {props.preview?.image?.covers ? (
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
              <span className="relative size-5.5 shrink-0">
                <KeyFace button={button} preview={props.preview} previews={props.previews} compact />
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{visualSummary(button, installed)}</span>
              <span className="shrink-0 text-xs text-faint">{t.change}</span>
            </PopoverTrigger>
            <PopoverContent side="left" align="start" sideOffset={12} className="w-[336px] p-3">
              <Suspense fallback={<Hint className="py-6 text-center text-xs">{t.loading}</Hint>}>
                <VisualPicker
                  button={button}
                  preview={props.preview}
                  platform={platform}
                  canAppIcon={opensFile(button)}
                  target={target}
                  onIcon={(icon, merge) => edit((current) => withIcon(current, icon, props.preview), merge)}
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
