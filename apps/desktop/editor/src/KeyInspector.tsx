import { useEffect, useState, type ReactNode } from "react";
import { api, describe } from "./api";
import { prefersDarkGlyph } from "./contrast";
import type { Action } from "./generated/Action";
import type { Button } from "./generated/Button";
import type { Icon } from "./generated/Icon";
import type { MediaKey } from "./generated/MediaKey";
import type { Change } from "./document";
import { HotkeyField } from "./HotkeyField";
import { lang, t } from "./i18n";
import { IconPicker } from "./IconPicker";
import { countButtons, removeButton, updateButton } from "./model";
import { PALETTE } from "./palette";

type ActionKind = keyof typeof t.actions;
type ImageKind = "none" | Icon["type"];

const MEDIA_KEYS: MediaKey[] = ["play_pause", "previous_track", "next_track", "volume_down", "volume_up", "mute"];
const ACTION_KINDS: ActionKind[] = ["none", "hotkey", "open", "text", "media", "macos_shortcut", "shell", "folder"];
const IMAGE_KINDS: ImageKind[] = ["none", "builtin", "emoji", "image", "app_icon"];

function isUrl(target: string): boolean {
  return target.includes("://") || target.startsWith("mailto:");
}

function opensFile(button: Button): boolean {
  return button.action?.type === "open" && button.action.target !== "" && !isUrl(button.action.target);
}

export function KeyInspector(props: {
  button: Button;
  change: Change;
  onOpenFolder: (id: string) => void;
  onDeleted: () => void;
  onError: (message: string) => void;
}) {
  const { button, change, onError } = props;
  const [actionKind, setActionKind] = useState<ActionKind>(button.folder ? "folder" : (button.action?.type ?? "none"));
  const [imageKind, setImageKind] = useState<ImageKind>(button.icon?.type ?? "none");
  const edit = (update: (button: Button) => Button, merge?: string) => change((config) => updateButton(config, button.id, update), merge);
  const setAction = (action: Action | undefined, merge?: string) => edit((current) => ({ ...current, action }), merge);
  const setIcon = (icon: Icon | undefined) => edit((current) => ({ ...current, icon }));
  const inside = countButtons(button);

  const chooseAction = (kind: ActionKind) => {
    if (button.folder && kind !== "folder" && inside > 0 && !window.confirm(t.confirmEmptyFolder(inside))) return;
    setActionKind(kind);
    edit((current) => {
      const base = { ...current, action: undefined, folder: undefined };
      if (kind === "folder") return { ...base, folder: current.folder ?? { pages: [{ buttons: [] }] } };
      if (kind === "media") return { ...base, action: { type: "media", key: "play_pause" } };
      if (kind === "open" || kind === "text" || kind === "macos_shortcut" || kind === "shell") return { ...base, action: emptyAction(kind) };
      return base;
    });
  };

  const chooseImage = (kind: ImageKind) => {
    setImageKind(kind);
    if (kind === "none") setIcon(undefined);
    if (kind === "app_icon") setIcon({ type: "app_icon" });
  };

  const pick = async (kind: "target" | "folder") => {
    try {
      return (await api.pick(kind)).path;
    } catch (failure) {
      onError(describe(failure));
      return null;
    }
  };

  const pickTarget = async () => {
    const path = await pick("target");
    if (!path) return;
    edit((current) => {
      const app = path.endsWith(".app") ? (path.split("/").at(-1)?.slice(0, -4) ?? "") : "";
      return {
        ...current,
        action: { type: "open", target: path },
        icon: current.icon ?? (app ? { type: "app_icon" } : undefined),
        title: current.title || app,
      };
    });
    if (path.endsWith(".app") && !button.icon) setImageKind("app_icon");
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { path } = await api.upload(file);
      setIcon({ type: "image", path });
    } catch (failure) {
      onError(describe(failure));
    }
  };

  const remove = () => {
    if (inside > 0 && !window.confirm(t.confirmDeleteFolder(inside))) return;
    change((config) => removeButton(config, button.id));
    props.onDeleted();
  };

  const action = button.action;
  return (
    <div className="inspector-body">
      <Section title={t.name}>
        <input
          aria-label={t.name}
          value={button.title}
          autoFocus={button.title === "" && !button.icon && !button.action && !button.folder}
          onChange={(event) => edit((current) => ({ ...current, title: event.target.value }), `title:${button.id}`)}
        />
      </Section>

      <Section title={t.image}>
        <div className="segmented" role="radiogroup" aria-label={t.image}>
          {IMAGE_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={imageKind === kind}
              disabled={kind === "app_icon" && !opensFile(button)}
              title={kind === "app_icon" && !opensFile(button) ? t.appIconHint : undefined}
              onClick={() => chooseImage(kind)}
            >
              {{ none: t.none, builtin: t.icon, emoji: t.emoji, image: t.picture, app_icon: t.appIcon }[kind]}
            </button>
          ))}
        </div>
        {imageKind === "builtin" && (
          <IconPicker value={button.icon?.type === "builtin" ? button.icon.name : undefined} onPick={(name) => setIcon({ type: "builtin", name })} />
        )}
        {imageKind === "emoji" && (
          <input
            className="emoji-input"
            aria-label={t.emoji}
            placeholder="🚀"
            value={button.icon?.type === "emoji" ? button.icon.value : ""}
            onChange={(event) => setIcon(event.target.value ? { type: "emoji", value: event.target.value } : undefined)}
          />
        )}
        {imageKind === "image" && (
          <label className="file-button">
            <input type="file" accept="image/*" onChange={(event) => void upload(event.target.files?.[0])} />
            <span>{t.choose}</span>
          </label>
        )}
        {imageKind === "app_icon" && !opensFile(button) && <p className="hint">{t.appIconHint}</p>}
      </Section>

      <Section title={t.background}>
        <div className="swatches" role="radiogroup" aria-label={t.background}>
          <button
            type="button"
            role="radio"
            className="swatch none"
            aria-checked={!button.background_color}
            aria-label={t.none}
            title={t.none}
            onClick={() => edit((current) => ({ ...current, background_color: undefined }))}
          />
          {PALETTE.map((swatch) => (
            <button
              key={swatch.hex}
              type="button"
              role="radio"
              className="swatch"
              style={{ background: swatch.hex }}
              aria-checked={button.background_color === swatch.hex}
              aria-label={swatch[lang]}
              title={swatch[lang]}
              onClick={() => edit((current) => ({ ...current, background_color: swatch.hex }))}
            />
          ))}
          <label className="swatch custom" title={t.customColor}>
            <input
              type="color"
              aria-label={t.customColor}
              value={(button.background_color ?? "#1F1F1F").toLowerCase()}
              onChange={(event) => edit((current) => ({ ...current, background_color: event.target.value.toUpperCase() }), `color:${button.id}`)}
            />
          </label>
        </div>
        {prefersDarkGlyph(button.background_color) && !PALETTE.some((swatch) => swatch.hex === button.background_color) && (
          <p className="hint">{t.darkGlyph}</p>
        )}
      </Section>

      <Section title={t.action}>
        <select aria-label={t.action} value={actionKind} onChange={(event) => chooseAction(event.target.value as ActionKind)}>
          {ACTION_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t.actions[kind]}
            </option>
          ))}
        </select>
        {actionKind === "hotkey" && (
          <HotkeyField value={action?.type === "hotkey" ? action.keys : ""} onCommit={(keys) => setAction({ type: "hotkey", keys }, `hotkey:${button.id}`)} />
        )}
        {actionKind === "open" && action?.type === "open" && (
          <div className="row">
            <input
              aria-label={t.actions.open}
              placeholder={t.openPlaceholder}
              value={action.target}
              spellCheck={false}
              onChange={(event) => setAction({ type: "open", target: event.target.value }, `open:${button.id}`)}
            />
            <button type="button" onClick={() => void pickTarget()}>
              {t.choose}
            </button>
          </div>
        )}
        {actionKind === "text" && action?.type === "text" && (
          <textarea
            aria-label={t.actions.text}
            placeholder={t.textPlaceholder}
            rows={3}
            value={action.text}
            onChange={(event) => setAction({ type: "text", text: event.target.value }, `text:${button.id}`)}
          />
        )}
        {actionKind === "media" && action?.type === "media" && (
          <select aria-label={t.actions.media} value={action.key} onChange={(event) => setAction({ type: "media", key: event.target.value as MediaKey })}>
            {MEDIA_KEYS.map((key) => (
              <option key={key} value={key}>
                {t.media[key]}
              </option>
            ))}
          </select>
        )}
        {actionKind === "macos_shortcut" && action?.type === "macos_shortcut" && (
          <ShortcutField value={action.name} onChange={(name) => setAction({ type: "macos_shortcut", name }, `shortcut:${button.id}`)} />
        )}
        {actionKind === "shell" && action?.type === "shell" && (
          <>
            <textarea
              className="mono"
              aria-label={t.command}
              placeholder="make deploy"
              rows={3}
              spellCheck={false}
              value={action.command}
              onChange={(event) => setAction({ ...action, command: event.target.value }, `shell:${button.id}`)}
            />
            <div className="row">
              <input
                aria-label={t.workingFolder}
                placeholder={`${t.workingFolder}: ${t.homeFolder}`}
                value={action.working_directory ?? ""}
                spellCheck={false}
                onChange={(event) => setAction({ ...action, working_directory: event.target.value || undefined }, `cwd:${button.id}`)}
              />
              <button
                type="button"
                onClick={() =>
                  void pick("folder").then((path) => path && setAction({ ...action, working_directory: path }))
                }
              >
                {t.choose}
              </button>
            </div>
          </>
        )}
        {actionKind === "folder" && button.folder && (
          <div className="row spread">
            <span className="hint">{t.keysInside(inside)}</span>
            <button type="button" onClick={() => props.onOpenFolder(button.id)}>
              {t.openFolder}
            </button>
          </div>
        )}
      </Section>

      <div className="footer">
        <button type="button" className="destructive" onClick={remove}>
          {t.deleteKey}
        </button>
      </div>
    </div>
  );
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

function ShortcutField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    api.shortcuts().then(setNames, () => setNames([]));
  }, []);
  return (
    <>
      <input list="shortcut-names" aria-label={t.actions.macos_shortcut} placeholder={t.shortcutPlaceholder} value={value} onChange={(event) => onChange(event.target.value)} />
      <datalist id="shortcut-names">
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
