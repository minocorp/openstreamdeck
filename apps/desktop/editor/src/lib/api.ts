import type { BuiltinPreset } from "@/generated/BuiltinPreset";
import type { CommitImportOutcome } from "@/generated/CommitImportOutcome";
import type { Config } from "@/generated/Config";
import type { DeviceInfo } from "@/generated/DeviceInfo";
import type { EditorEvent } from "@/generated/EditorEvent";
import type { EditorSettings } from "@/generated/EditorSettings";
import type { EditorState } from "@/generated/EditorState";
import type { ImportPreview } from "@/generated/ImportPreview";
import type { ImportTextRequest } from "@/generated/ImportTextRequest";
import type { InstalledApp } from "@/generated/InstalledApp";
import type { MirrorRequest } from "@/generated/MirrorRequest";
import type { PairingQr } from "@/generated/PairingQr";
import type { Pick as PickKind } from "@/generated/Pick";
import type { Picked } from "@/generated/Picked";
import type { PickRequest } from "@/generated/PickRequest";
import type { PortableProfile } from "@/generated/PortableProfile";
import type { Problem } from "@/generated/Problem";
import type { RunOutcome } from "@/generated/RunOutcome";
import type { RunningApp } from "@/generated/RunningApp";
import type { SaveFileOutcome } from "@/generated/SaveFileOutcome";
import type { SaveFileRequest } from "@/generated/SaveFileRequest";
import type { SettingsUpdate } from "@/generated/SettingsUpdate";
import type { ShareLinkResult } from "@/generated/ShareLinkResult";
import type { Uploaded } from "@/generated/Uploaded";
import { t } from "@/lib/i18n";
import { detectPlatform } from "@/lib/platform";

const KEY_STORAGE = "openstreamdeck.key";
const NATIVE_STORAGE = "openstreamdeck.native";

function readLaunch(): { key: string | null; screen: string | null; native: boolean } {
  if (typeof location === "undefined" || typeof sessionStorage === "undefined") {
    return { key: null, screen: null, native: false };
  }
  const params = new URLSearchParams(location.hash.slice(1));
  const key = params.get("key");
  const nativeParam = params.get("native");
  if (key) {
    sessionStorage.setItem(KEY_STORAGE, key);
  }
  if (nativeParam === "1") {
    sessionStorage.setItem(NATIVE_STORAGE, "1");
  }
  if (key || nativeParam) {
    history.replaceState(null, "", location.pathname);
  }
  return {
    key: key ?? sessionStorage.getItem(KEY_STORAGE),
    screen: params.get("screen"),
    native: nativeParam === "1" || sessionStorage.getItem(NATIVE_STORAGE) === "1",
  };
}

export const launch = readLaunch();

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: BodyInit, type?: string): Promise<T> {
  const headers: Record<string, string> = { "x-editor-key": launch.key ?? "" };
  if (type) headers["content-type"] = type;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { method, body: body ?? null, headers });
  } catch {
    throw new ApiError(0, t.offline);
  }
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Problem | null;
    throw new ApiError(response.status, problem?.error ?? response.statusText);
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

export function describe(error: unknown): string {
  if (!(error instanceof ApiError)) return String(error);
  if (error.status === 0) return t.offline;
  if (error.status === 401) return detectPlatform() === "windows" ? t.noKeyWin : t.noKey;
  if (error.status === 422) return t.notSaved(error.message);
  if (error.status === 501) return t.pickUnavailable;
  return error.message;
}

const json = "application/json";

export const api = {
  state: () => call<EditorState>("GET", "/state"),
  save: (config: Config) => call<EditorState>("PUT", "/config", JSON.stringify(config), json),
  icons: () => call<Record<string, string>>("GET", "/icons"),
  devices: () => call<DeviceInfo[]>("GET", "/devices"),
  removeDevice: (id: string) => call<void>("DELETE", `/devices/${encodeURIComponent(id)}`),
  startPairing: () => call<PairingQr>("POST", "/pairing"),
  cancelPairing: () => call<void>("DELETE", "/pairing"),
  pick: (kind: PickKind) => call<Picked>("POST", "/pick", JSON.stringify({ kind } satisfies PickRequest), json),
  apps: () => call<RunningApp[]>("GET", "/apps"),
  installedApps: () => call<InstalledApp[]>("GET", "/apps/installed"),
  run: (id: string) => call<RunOutcome>("POST", `/run/${encodeURIComponent(id)}`),
  mirror: (profileId: string | null) => call<void>("PUT", "/mirror", JSON.stringify({ profile_id: profileId } satisfies MirrorRequest), json),
  updateSettings: (update: SettingsUpdate) => call<EditorSettings>("PUT", "/settings", JSON.stringify(update), json),
  requestPermission: () => call<void>("POST", "/permission"),
  checkForUpdates: () => call<void>("POST", "/update"),
  shortcuts: () => call<string[]>("GET", "/shortcuts"),
  upload: (file: Blob) => call<Uploaded>("POST", "/images", file, "application/octet-stream"),
  presets: () => call<BuiltinPreset[]>("GET", "/presets"),
  exportProfile: (id: string, includeImages = true) =>
    call<PortableProfile>("GET", `/profiles/${encodeURIComponent(id)}/export?include_images=${includeImages}`),
  shareProfileLink: (id: string) => call<ShareLinkResult>("POST", `/profiles/${encodeURIComponent(id)}/share-link`),
  saveFile: (request: SaveFileRequest) => call<SaveFileOutcome>("POST", "/save-file", JSON.stringify(request), json),
  parseImportBytes: (file: Blob) => call<ImportPreview>("POST", "/imports/parse", file, "application/octet-stream"),
  parseImportText: (text: string) =>
    call<ImportPreview>("POST", "/imports/from-text", JSON.stringify({ text } satisfies ImportTextRequest), json),
  pendingImports: () => call<ImportPreview[]>("GET", "/imports/pending"),
  commitImport: (id: string) => call<CommitImportOutcome>("POST", `/imports/${encodeURIComponent(id)}/commit`),
  discardImport: (id: string) => call<void>("DELETE", `/imports/${encodeURIComponent(id)}`),
};

export function stagedImportImageUrl(importId: string, key: string): string {
  return `/api/imports/${encodeURIComponent(importId)}/image?${new URLSearchParams({ key })}`;
}

export async function saveTextFile(filename: string, extension: string, content: string): Promise<boolean> {
  try {
    const result = await api.saveFile({ filename, extension, content });
    return result.saved;
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 501) throw error;
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  }
}

export function parseSseEvents(buffer: string): { events: EditorEvent[]; remainder: string } {
  const events: EditorEvent[] = [];
  let rest = buffer;
  let boundary = rest.indexOf("\n\n");
  while (boundary !== -1) {
    const raw = rest.slice(0, boundary);
    rest = rest.slice(boundary + 2);
    for (const line of raw.split("\n")) {
      if (line.startsWith("data:")) {
        const payload = line.slice(5).trim();
        if (!payload) continue;
        try {
          events.push(JSON.parse(payload) as EditorEvent);
        } catch {
          // Ignore malformed event chunks.
        }
      }
    }
    boundary = rest.indexOf("\n\n");
  }
  return { events, remainder: rest };
}

export function subscribeEvents(onEvent: (event: EditorEvent) => void): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let retryTimer: number | null = null;

  const connect = async () => {
    if (stopped) return;
    controller = new AbortController();
    try {
      const response = await fetch("/api/events", {
        headers: { "x-editor-key": launch.key ?? "", accept: "text/event-stream" },
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        if (response.status === 401) return;
        throw new Error("sse failed");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = parseSseEvents(buffer);
        buffer = parsed.remainder;
        for (const event of parsed.events) onEvent(event);
      }
    } catch {
      // Reconnect quietly on network interruption.
    }
    if (!stopped) {
      retryTimer = window.setTimeout(() => void connect(), 2500);
    }
  };

  void connect();

  return () => {
    stopped = true;
    controller?.abort();
    if (retryTimer !== null) window.clearTimeout(retryTimer);
  };
}

export function imageUrl(id: string): string {
  return `/api/images/${id}`;
}

// Icons need the editor key, which an <img> can't send, so they come back as blob URLs.
export async function appIconUrl(path: string, size = 64): Promise<string | null> {
  const query = new URLSearchParams({ path, size: String(size) });
  const response = await fetch(`/api/app-icon?${query}`, { headers: { "x-editor-key": launch.key ?? "" } }).catch(() => null);
  return response?.ok ? URL.createObjectURL(await response.blob()) : null;
}
