import { useCallback, useEffect, useRef, useState } from "react";
import type { Config } from "@/generated/Config";
import type { EditorState } from "@/generated/EditorState";
import type { Platform } from "@/generated/Platform";
import type { Preview } from "@/generated/Preview";
import { api, ApiError, describe, launch } from "@/lib/api";
import { t } from "@/lib/i18n";
import { detectPlatform } from "@/lib/platform";

const HISTORY_LIMIT = 200;
export const MERGE_WINDOW = 1500;

// Returns what the update made, or null when it changed nothing.
export type Change = <R extends Config | { config: Config }>(update: (config: Config) => R | null, merge?: string) => R | null;
export type Step = { before: Config; after: Config } | null;

export function shouldMergeEdit(last: { key: string; at: number } | null, merge: string | undefined, now: number): boolean {
  return merge !== undefined && last !== null && last.key === merge && now - last.at <= MERGE_WINDOW;
}

export function useDocument() {
  const [config, setConfig] = useState<Config | null>(null);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  const [platform, setPlatform] = useState<Platform>(detectPlatform);
  const [activeProfileId, setActiveProfileId] = useState<string>("");
  const [canPostEvents, setCanPostEvents] = useState<boolean>(true);
  const [opensAtLogin, setOpensAtLogin] = useState<boolean>(false);
  const [nativeWindow, setNativeWindow] = useState<boolean>(launch.native);
  const [availableUpdate, setAvailableUpdate] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveFailed, setSaveFailed] = useState<boolean>(false);
  const [historyCounts, setHistoryCounts] = useState<{ past: number; future: number }>({ past: 0, future: 0 });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const revision = useRef(0);
  const current = useRef<Config | null>(null);
  const lastSaved = useRef<Config | null>(null);
  const past = useRef<Config[]>([]);
  const future = useRef<Config[]>([]);
  const lastMerge = useRef<{ key: string; at: number } | null>(null);
  const queue = useRef<{ busy: boolean; next: Config | null }>({ busy: false, next: null });

  const syncHistory = useCallback(() => {
    setHistoryCounts({ past: past.current.length, future: future.current.length });
  }, []);

  const adopt = useCallback((state: EditorState) => {
    revision.current = state.revision;
    current.current = state.config;
    lastSaved.current = state.config;
    setConfig(state.config);
    setPreviews(state.previews);
    setPlatform(state.platform);
    setActiveProfileId(state.active_profile_id);
    setCanPostEvents(state.can_post_events);
    setOpensAtLogin(state.opens_at_login);
    setNativeWindow(state.native_window || launch.native);
    setAvailableUpdate(state.available_update);
    setSaveFailed(false);
  }, []);

  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    api.state().then(
      (state) => {
        adopt(state);
        if (state.recovered_from) setNotice(t.recovered(state.recovered_from));
        setLoading(false);
      },
      (failure: unknown) => {
        setError(describe(failure));
        setLoading(false);
      },
    );
  }, [adopt]);

  useEffect(() => {
    reload();
  }, [reload]);

  const save = useCallback(
    async (nextConfig: Config) => {
      const pending = queue.current;
      pending.next = nextConfig;
      if (pending.busy) return;
      pending.busy = true;
      setSaving(true);
      while (pending.next) {
        const next = pending.next;
        pending.next = null;
        try {
          const saved = await api.save(next, revision.current);
          revision.current = saved.revision;
          lastSaved.current = saved.config;
          if (!pending.next) {
            setPreviews(saved.previews);
            setActiveProfileId(saved.active_profile_id);
          }
          setSaveFailed(false);
          setError(null);
        } catch (failure) {
          const status = failure instanceof ApiError ? failure.status : 0;
          if (status === 409) {
            // Someone else saved first. Their deck wins: ours, and the history that led to it, are built on an old one.
            try {
              adopt(await api.state());
              pending.next = null;
              past.current = [];
              future.current = [];
              lastMerge.current = null;
              syncHistory();
              setError(null);
              setNotice(t.changedElsewhere);
            } catch (reloading) {
              setError(describe(reloading));
              setSaveFailed(true);
            }
            continue;
          }
          setError(describe(failure));
          // On 422 validation rejection, roll back client state to the last accepted server snapshot so UI never diverges.
          if (status === 422 && lastSaved.current && !pending.next) {
            current.current = lastSaved.current;
            setConfig(lastSaved.current);
            setSaveFailed(false);
          } else {
            setSaveFailed(true);
          }
        }
      }
      pending.busy = false;
      setSaving(false);
    },
    [adopt, syncHistory],
  );

  const retrySave = useCallback(() => {
    if (current.current) {
      void save(current.current);
    } else {
      reload();
    }
  }, [save, reload]);

  const apply = useCallback(
    (nextConfig: Config) => {
      current.current = nextConfig;
      setConfig(nextConfig);
      void save(nextConfig);
    },
    [save],
  );

  const change = useCallback(
    <R extends Config | { config: Config }>(update: (config: Config) => R | null, merge?: string): R | null => {
      const base = current.current;
      if (!base) return null;
      const made = update(base);
      const next: Config | null = made && ("config" in made ? made.config : (made as Config));
      if (!next || next === base) return null;
      const now = Date.now();
      if (!shouldMergeEdit(lastMerge.current, merge, now)) {
        past.current = [...past.current.slice(-HISTORY_LIMIT + 1), base];
      }
      future.current = [];
      lastMerge.current = merge === undefined ? null : { key: merge, at: now };
      syncHistory();
      apply(next);
      return made;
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
    setPreviews,
    platform,
    activeProfileId,
    setActiveProfileId,
    canPostEvents,
    setCanPostEvents,
    opensAtLogin,
    setOpensAtLogin,
    nativeWindow,
    availableUpdate,
    setAvailableUpdate,
    loading,
    saving,
    saveFailed,
    canUndo: historyCounts.past > 0,
    canRedo: historyCounts.future > 0,
    error,
    setError,
    notice,
    setNotice,
    change,
    undo,
    redo,
    reload,
    retrySave,
  };
}
