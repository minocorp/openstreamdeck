import { useCallback, useEffect, useRef, useState } from "react";
import { api, describe, launch } from "./api";
import type { Config } from "./generated/Config";
import type { Platform } from "./generated/Platform";
import type { Preview } from "./generated/Preview";
import { detectPlatform } from "./platform";

const HISTORY_LIMIT = 200;
const MERGE_WINDOW = 1500;

export type Change = (update: (config: Config) => Config | null, merge?: string) => void;
export type Step = { before: Config; after: Config } | null;

export function useDocument() {
  const [config, setConfig] = useState<Config | null>(null);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  const [platform, setPlatform] = useState<Platform>(detectPlatform);
  const [activeProfileId, setActiveProfileId] = useState<string>("");
  const [canPostEvents, setCanPostEvents] = useState<boolean>(true);
  const [opensAtLogin, setOpensAtLogin] = useState<boolean>(false);
  const [nativeWindow, setNativeWindow] = useState<boolean>(launch.native);
  const [saving, setSaving] = useState<boolean>(false);
  const [historyCounts, setHistoryCounts] = useState<{ past: number; future: number }>({ past: 0, future: 0 });
  const [error, setError] = useState<string | null>(null);

  const current = useRef<Config | null>(null);
  const past = useRef<Config[]>([]);
  const future = useRef<Config[]>([]);
  const lastMerge = useRef<{ key: string; at: number } | null>(null);
  const queue = useRef<{ busy: boolean; next: Config | null }>({ busy: false, next: null });

  const syncHistory = useCallback(() => {
    setHistoryCounts({ past: past.current.length, future: future.current.length });
  }, []);

  useEffect(() => {
    api.state().then(
      (state) => {
        current.current = state.config;
        setConfig(state.config);
        setPreviews(state.previews);
        setPlatform(state.platform);
        setActiveProfileId(state.active_profile_id);
        setCanPostEvents(state.can_post_events);
        setOpensAtLogin(state.opens_at_login);
        setNativeWindow(state.native_window || launch.native);
      },
      (failure: unknown) => setError(describe(failure)),
    );
  }, []);

  const save = useCallback(async (config: Config) => {
    const pending = queue.current;
    pending.next = config;
    if (pending.busy) return;
    pending.busy = true;
    setSaving(true);
    while (pending.next) {
      const next = pending.next;
      pending.next = null;
      try {
        const saved = await api.save(next);
        if (!pending.next) {
          setPreviews(saved.previews);
          setActiveProfileId(saved.active_profile_id);
        }
        setError(null);
      } catch (failure) {
        setError(describe(failure));
      }
    }
    pending.busy = false;
    setSaving(false);
  }, []);

  const apply = useCallback(
    (config: Config) => {
      current.current = config;
      setConfig(config);
      void save(config);
    },
    [save],
  );

  const change: Change = useCallback(
    (update, merge) => {
      const base = current.current;
      if (!base) return;
      const next = update(base);
      if (!next || next === base) return;
      const now = Date.now();
      const last = lastMerge.current;
      if (merge === undefined || last?.key !== merge || now - last.at > MERGE_WINDOW) {
        past.current = [...past.current.slice(-HISTORY_LIMIT + 1), base];
      }
      future.current = [];
      lastMerge.current = merge === undefined ? null : { key: merge, at: now };
      syncHistory();
      apply(next);
    },
    [apply, syncHistory],
  );

  const step = useCallback(
    (from: { current: Config[] }, to: { current: Config[] }): Step => {
      const target = from.current.at(-1);
      const base = current.current;
      if (!target || !base) return null;
      from.current = from.current.slice(0, -1);
      to.current = [...to.current, base];
      lastMerge.current = null;
      syncHistory();
      apply(target);
      return { before: base, after: target };
    },
    [apply, syncHistory],
  );

  const undo = useCallback(() => step(past, future), [step]);
  const redo = useCallback(() => step(future, past), [step]);

  return {
    config,
    previews,
    platform,
    activeProfileId,
    setActiveProfileId,
    canPostEvents,
    setCanPostEvents,
    opensAtLogin,
    setOpensAtLogin,
    nativeWindow,
    saving,
    canUndo: historyCounts.past > 0,
    canRedo: historyCounts.future > 0,
    error,
    setError,
    change,
    undo,
    redo,
  };
}
