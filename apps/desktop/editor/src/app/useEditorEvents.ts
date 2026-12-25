import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyStatus } from "@/features/deck/KeyFace";
import type { DeviceInfo } from "@/generated/DeviceInfo";
import { api, subscribeEvents } from "@/lib/api";

export function useEditorEvents(options: {
  canPostEvents: boolean;
  setActiveProfileId: (id: string) => void;
  setCanPostEvents: (allowed: boolean) => void;
  setOpensAtLogin: (enabled: boolean) => void;
  setAvailableUpdate: (version: string | null) => void;
  onOpenPair: () => void;
  onImportPending: () => void;
  onNotice: (message: string) => void;
}) {
  const {
    canPostEvents,
    setActiveProfileId,
    setCanPostEvents,
    setOpensAtLogin,
    setAvailableUpdate,
    onOpenPair,
    onImportPending,
    onNotice,
  } = options;

  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [pressedStatus, setPressedStatus] = useState<Record<string, KeyStatus>>({});
  const pressTimers = useRef<Map<string, number>>(new Map());

  const refreshDevices = useCallback(() => {
    api.devices().then(setDevices, () => setDevices([]));
  }, []);

  useEffect(() => {
    refreshDevices();
    const timers = pressTimers.current;
    const unsubscribe = subscribeEvents((event) => {
      if (event.type === "devices_changed") {
        setDevices(event.devices);
      } else if (event.type === "active_profile_changed") {
        setActiveProfileId(event.profile_id);
      } else if (event.type === "settings_changed") {
        setOpensAtLogin(event.opens_at_login);
        setCanPostEvents(event.can_post_events);
      } else if (event.type === "update_available") {
        setAvailableUpdate(event.version);
      } else if (event.type === "import_pending") {
        onImportPending();
      } else if (event.type === "notice") {
        onNotice(event.message);
      } else if (event.type === "button_pressed") {
        const { button_id, ok } = event;
        const prev = timers.get(button_id);
        if (prev !== undefined) window.clearTimeout(prev);
        setPressedStatus((current) => ({ ...current, [button_id]: ok ? "ok" : "failed" }));
        const timer = window.setTimeout(() => {
          timers.delete(button_id);
          setPressedStatus((current) => {
            if (!(button_id in current)) return current;
            const copy = { ...current };
            delete copy[button_id];
            return copy;
          });
        }, 900);
        timers.set(button_id, timer);
      }
    });
    return () => {
      unsubscribe();
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, [refreshDevices, setActiveProfileId, setCanPostEvents, setOpensAtLogin, setAvailableUpdate, onImportPending, onNotice]);

  useEffect(() => {
    window.addEventListener("osd:open-pair", onOpenPair);
    return () => window.removeEventListener("osd:open-pair", onOpenPair);
  }, [onOpenPair]);

  // Re-check Accessibility permission immediately when the user returns from System Settings.
  useEffect(() => {
    if (canPostEvents) return;
    const onFocus = () => {
      void api
        .state()
        .then((state) => {
          setCanPostEvents(state.can_post_events);
          setOpensAtLogin(state.opens_at_login);
          setAvailableUpdate(state.available_update);
        })
        .catch(() => undefined);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [canPostEvents, setCanPostEvents, setOpensAtLogin, setAvailableUpdate]);

  return { devices, refreshDevices, pressedStatus };
}
