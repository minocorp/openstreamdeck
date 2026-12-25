import { useEffect, useMemo, useState } from "react";
import type { BuiltinPreset } from "@/generated/BuiltinPreset";
import type { InstalledApp } from "@/generated/InstalledApp";
import type { Platform } from "@/generated/Platform";
import type { Profile } from "@/generated/Profile";
import { api } from "@/lib/api";
import { lang } from "@/lib/i18n";

let cachedPresets: BuiltinPreset[] | null = null;
let presetsRequest: Promise<BuiltinPreset[]> | null = null;

export function useBuiltinPresets(): BuiltinPreset[] {
  const [presets, setPresets] = useState<BuiltinPreset[]>(cachedPresets ?? []);
  useEffect(() => {
    if (cachedPresets) return;
    presetsRequest ??= api.presets().catch(() => []);
    let alive = true;
    void presetsRequest.then((list) => {
      if (list.length > 0) cachedPresets = list;
      if (alive) setPresets(list);
    });
    return () => {
      alive = false;
    };
  }, []);
  return presets;
}

export function presetTitle(preset: BuiltinPreset): string {
  return lang === "ko" ? (preset.name.ko ?? preset.name.en) : preset.name.en;
}

export function presetSummary(preset: BuiltinPreset): string {
  return lang === "ko" ? (preset.summary.ko ?? preset.summary.en) : preset.summary.en;
}

export function presetProfile(preset: BuiltinPreset): Profile {
  return lang === "ko" ? preset.profile_ko : preset.profile_en;
}

export function isPresetInstalled(preset: BuiltinPreset, apps: InstalledApp[], platform: Platform): boolean {
  const ids = platform === "windows" ? preset.apps.windows : preset.apps.macos;
  const names = preset.apps.match_names;
  if (ids.length === 0 && names.length === 0) return false;
  const lowerIds = new Set(ids.map((id) => id.toLowerCase()));
  const lowerNames = names.map((name) => name.toLowerCase());
  return apps.some((app) => {
    const bundle = app.bundle_id.toLowerCase();
    if (lowerIds.has(bundle)) return true;
    const display = app.name.toLowerCase();
    return lowerNames.some((needle) => display === needle || display.includes(needle));
  });
}

export function useRankedPresets(apps: InstalledApp[], platform: Platform): { preset: BuiltinPreset; installed: boolean }[] {
  const presets = useBuiltinPresets();
  return useMemo(() => {
    const ranked = presets.map((preset) => ({ preset, installed: isPresetInstalled(preset, apps, platform) }));
    return ranked.sort((a, b) => Number(b.installed) - Number(a.installed));
  }, [presets, apps, platform]);
}
