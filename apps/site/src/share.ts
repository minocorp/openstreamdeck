import { deflateSync, inflateSync } from "fflate";
import type { Face, Grid } from "./protocol.ts";

export type MediaKey = "play_pause" | "next_track" | "previous_track" | "volume_up" | "volume_down" | "mute";

export type WireAction =
  | { k: "h"; v: string }
  | { k: "o"; v: string }
  | { k: "t"; v: string }
  | { k: "m"; v: MediaKey }
  | { k: "s"; v: string };

export type WireKey = {
  s: number;
  t?: string;
  i?: string;
  e?: string;
  c?: string;
  act?: WireAction;
  f?: WireKey[][];
};

export type WireDeck = {
  v: number;
  n: string;
  g: [number, number];
  p: "m" | "w";
  a?: string[];
  pages: WireKey[][];
};

export type PresetActionLeaf = { type: string; keys?: string; key?: MediaKey; target?: string; text?: string };

export type PresetKey = {
  slot: number;
  title: { en: string; ko?: string };
  icon?: string;
  emoji?: string;
  color?: string;
  action?: PresetActionLeaf | { macos?: PresetActionLeaf; windows?: PresetActionLeaf };
};

export type PresetFile = {
  slug: string;
  category: string;
  name: { en: string; ko?: string };
  summary: { en: string; ko?: string };
  grid: Grid;
  apps?: { macos?: string[]; windows?: string[]; match_names?: string[] };
  keys: PresetKey[];
};

const MAX_ENCODED_LEN = 32 * 1024;
const MAX_DECOMPRESSED_BYTES = 256 * 1024;
const MAX_KEYS = 512;
const MAX_DEPTH = 8;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

export function safeHexColor(color: string | undefined): string | undefined {
  return color && HEX_COLOR.test(color) ? color.toUpperCase() : undefined;
}

export function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function encodeWireDeck(deck: WireDeck): string {
  const raw = new TextEncoder().encode(JSON.stringify(deck));
  const compressed = deflateSync(raw, { level: 9 });
  return bytesToBase64Url(compressed);
}

export function decodeWireDeck(encoded: string): WireDeck | null {
  const trimmed = encoded.trim();
  if (!trimmed || trimmed.length > MAX_ENCODED_LEN) return null;
  try {
    const compressed = base64UrlToBytes(trimmed);
    // Cap decompressed output size to guard against decompression bombs.
    const out = inflateSync(compressed, { out: new Uint8Array(MAX_DECOMPRESSED_BYTES + 1) });
    if (out.length > MAX_DECOMPRESSED_BYTES) return null;
    const parsed: unknown = JSON.parse(new TextDecoder().decode(out));
    return sanitizeWireDeck(parsed);
  } catch {
    return null;
  }
}

function sanitizeWireDeck(value: unknown): WireDeck | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.v !== 1 || !Array.isArray(raw.g) || raw.g.length !== 2) return null;
  const cols = clampSide(raw.g[0]);
  const rows = clampSide(raw.g[1]);
  const p = raw.p === "w" ? "w" : "m";
  const name = typeof raw.n === "string" && raw.n.trim() ? raw.n.trim().slice(0, 80) : "Shared Deck";
  const apps = Array.isArray(raw.a) ? raw.a.filter((x): x is string => typeof x === "string").slice(0, 32) : [];
  if (!Array.isArray(raw.pages)) return null;
  const counter = { count: 0 };
  const pages = raw.pages.slice(0, 16).map((page) => sanitizeWirePage(page, cols * rows, 0, 0, counter));
  return { v: 1, n: name, g: [cols, rows], p, a: apps.length ? apps : undefined, pages: pages.length ? pages : [[]] };
}

function clampSide(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 5;
  return Math.max(2, Math.min(8, n));
}

function sanitizeWirePage(page: unknown, cells: number, firstSlot: number, depth: number, counter: { count: number }): WireKey[] {
  if (!Array.isArray(page) || depth > MAX_DEPTH) return [];
  const used = new Set<number>();
  const out: WireKey[] = [];
  for (const item of page) {
    if (counter.count >= MAX_KEYS) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const raw = item as Record<string, unknown>;
    const slot = typeof raw.s === "number" && Number.isInteger(raw.s) ? raw.s : -1;
    if (slot < firstSlot || slot >= cells || used.has(slot)) continue;
    used.add(slot);
    counter.count += 1;
    const key: WireKey = { s: slot };
    if (typeof raw.t === "string" && raw.t) key.t = raw.t.slice(0, 48);
    if (typeof raw.i === "string" && /^[a-z0-9-]+$/.test(raw.i)) key.i = raw.i;
    if (typeof raw.e === "string" && raw.e) key.e = raw.e.slice(0, 16);
    const color = safeHexColor(typeof raw.c === "string" ? raw.c : undefined);
    if (color) key.c = color;
    if (Array.isArray(raw.f) && depth < MAX_DEPTH) {
      key.f = raw.f.slice(0, 8).map((child) => sanitizeWirePage(child, cells, 1, depth + 1, counter));
    } else if (raw.act && typeof raw.act === "object" && !Array.isArray(raw.act)) {
      const act = raw.act as Record<string, unknown>;
      if ((act.k === "h" || act.k === "o" || act.k === "t" || act.k === "m" || act.k === "s") && typeof act.v === "string") {
        key.act = { k: act.k, v: act.v.slice(0, 512) } as WireAction;
      }
    }
    out.push(key);
  }
  return out;
}

export function presetToWireDeck(preset: PresetFile, locale: "en" | "ko", platform: "macos" | "windows"): WireDeck {
  const name = locale === "ko" ? (preset.name.ko ?? preset.name.en) : preset.name.en;
  const apps = platform === "windows" ? preset.apps?.windows : preset.apps?.macos;
  const keys: WireKey[] = preset.keys.map((item) => {
    const title = locale === "ko" ? (item.title.ko ?? item.title.en) : item.title.en;
    const resolved =
      item.action && ("macos" in item.action || "windows" in item.action)
        ? platform === "windows"
          ? item.action.windows
          : item.action.macos
        : (item.action as { type: string; keys?: string; key?: MediaKey; target?: string; text?: string } | undefined);
    let act: WireAction | undefined;
    if (resolved?.type === "hotkey" && resolved.keys) act = { k: "h", v: resolved.keys };
    else if (resolved?.type === "media" && resolved.key) act = { k: "m", v: resolved.key };
    else if (resolved?.type === "open" && resolved.target) act = { k: "o", v: resolved.target };
    else if (resolved?.type === "text" && resolved.text) act = { k: "t", v: resolved.text };
    return {
      s: item.slot,
      t: title,
      ...(item.icon ? { i: item.icon } : {}),
      ...(item.emoji ? { e: item.emoji } : {}),
      ...(item.color ? { c: safeHexColor(item.color) } : {}),
      ...(act ? { act } : {}),
    };
  });
  return {
    v: 1,
    n: name,
    g: [preset.grid.columns, preset.grid.rows],
    p: platform === "windows" ? "w" : "m",
    a: apps && apps.length ? apps : undefined,
    pages: [keys],
  };
}

export function wireDeckToPortableJson(deck: WireDeck): string {
  let nextId = 1;
  const toButtons = (keys: WireKey[]): Record<string, unknown>[] =>
    keys.map((key) => {
      const id = `b_web_${nextId++}`;
      const button: Record<string, unknown> = { id, slot: key.s, title: key.t ?? "" };
      if (key.i) button.icon = { type: "builtin", name: key.i };
      else if (key.e) button.icon = { type: "emoji", value: key.e };
      if (key.c) button.background_color = key.c;
      if (key.f) {
        button.folder = { pages: key.f.map((page) => ({ buttons: toButtons(page) })) };
      } else if (key.act) {
        if (key.act.k === "h") button.action = { type: "hotkey", keys: key.act.v };
        else if (key.act.k === "o") button.action = { type: "open", target: key.act.v };
        else if (key.act.k === "t") button.action = { type: "text", text: key.act.v };
        else if (key.act.k === "m") button.action = { type: "media", key: key.act.v };
        else if (key.act.k === "s") button.action = { type: "macos_shortcut", name: key.act.v };
      }
      return button;
    });
  const grid = { columns: deck.g[0], rows: deck.g[1] };
  const portable = {
    format: "openstreamdeck.profile",
    version: 1,
    source_platform: deck.p === "w" ? "windows" : "macos",
    grid,
    profile: {
      id: "p_shared",
      name: deck.n,
      grid,
      ...(deck.a && deck.a.length ? { auto_switch: { apps: deck.a } } : {}),
      pages: deck.pages.map((page) => ({ buttons: toButtons(page) })),
    },
  };
  return JSON.stringify(portable, null, 2) + "\n";
}

export function wirePageToFaces(keys: WireKey[], grid: Grid): (Face | null)[] {
  const cells = grid.columns * grid.rows;
  const bySlot = new Map<number, WireKey>();
  for (const key of keys) bySlot.set(key.s, key);
  return Array.from({ length: cells }, (_, slot) => {
    const key = bySlot.get(slot);
    if (!key) return null;
    return {
      title: key.t ?? "",
      icon: key.i,
      emoji: key.e,
      color: safeHexColor(key.c),
      children: key.f ? key.f[0]?.slice(0, 4).map((child) => safeHexColor(child.c) ?? null) : undefined,
    };
  });
}

export function countWireKeys(deck: WireDeck): number {
  const walk = (pages: WireKey[][]): number =>
    pages.reduce((sum, page) => sum + page.reduce((s, k) => s + 1 + (k.f ? walk(k.f) : 0), 0), 0);
  return walk(deck.pages);
}

export function formatWireAction(act: WireAction | undefined, locale: "en" | "ko"): string {
  if (!act) return "";
  switch (act.k) {
    case "h":
      return act.v
        .split("+")
        .map((part) => {
          const p = part.toLowerCase();
          if (p === "cmd") return "⌘";
          if (p === "ctrl") return "Ctrl";
          if (p === "alt") return "Alt";
          if (p === "shift") return "⇧";
          if (p === "win") return "Win";
          return p.length === 1 ? p.toUpperCase() : p[0]!.toUpperCase() + p.slice(1);
        })
        .join("+");
    case "m":
      return locale === "ko" ? `미디어 · ${act.v.replace("_", " ")}` : `Media · ${act.v.replace("_", " ")}`;
    case "o":
      return act.v;
    case "t":
      return locale === "ko" ? "텍스트 입력" : "Type text";
    case "s":
      return locale === "ko" ? `단축어 · ${act.v}` : `Shortcut · ${act.v}`;
  }
}
