import type { Config } from "@/generated/Config";
import type { Uploaded } from "@/generated/Uploaded";
import { allButtons, updateButtons } from "@/lib/model";

export type Backup = Config & { images?: Record<string, string> };

export function parseBackup(text: string): Backup | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const backup = value as Partial<Backup>;
  if (typeof backup.version !== "number" || typeof backup.default_profile_id !== "string") return null;
  if (!backup.grid || typeof backup.grid.columns !== "number" || typeof backup.grid.rows !== "number") return null;
  if (!Array.isArray(backup.profiles) || backup.profiles.length === 0) return null;
  const whole = backup.profiles.every((profile) => profile && typeof profile.id === "string" && Array.isArray(profile.pages));
  return whole ? (backup as Backup) : null;
}

function decode(base64: string): Blob {
  return new Blob([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))]);
}

// Stores the backup's pictures and points the keys at them. `lost` are the keys whose picture it could not bring.
export async function restore(
  { images = {}, ...config }: Backup,
  upload: (picture: Blob) => Promise<Uploaded>,
): Promise<{ config: Config; lost: string[] }> {
  const stored = new Map<string, Promise<string | null>>();
  const store = (name: string): Promise<string | null> => {
    let pending = stored.get(name);
    if (!pending) {
      const data = images[name];
      pending = data === undefined ? Promise.resolve(null) : Promise.resolve().then(() => upload(decode(data))).then(({ path }) => path, () => null);
      stored.set(name, pending);
    }
    return pending;
  };

  const paths = new Map<string, string>();
  const lost: string[] = [];
  await Promise.all(
    allButtons(config).map(async ({ id, icon }) => {
      if (icon?.type !== "image") return;
      const path = await store(icon.path.split("/").at(-1) ?? "");
      if (path) paths.set(id, path);
      else lost.push(id);
    }),
  );
  const restored = updateButtons(config, paths.keys(), (button) => {
    const path = paths.get(button.id);
    return path && button.icon?.type === "image" ? { ...button, icon: { ...button.icon, path } } : button;
  });
  return { config: restored, lost };
}
