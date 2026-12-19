import { useCallback, useEffect, useRef, useState } from "react";
import { api, describe } from "./api";
import type { DeviceInfo } from "./generated/DeviceInfo";
import type { PairingQr } from "./generated/PairingQr";
import { lang, t } from "./i18n";

const POLL = 1500;
const relative = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31536000],
  ["month", 2592000],
  ["week", 604800],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

function ago(seconds: number, now: number): string {
  const elapsed = Math.max(0, now / 1000 - seconds);
  for (const [unit, size] of UNITS) {
    if (elapsed >= size) return relative.format(-Math.floor(elapsed / size), unit);
  }
  return relative.format(0, "minute");
}

function clock(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function Devices({ pairNow, onError }: { pairNow: boolean; onError: (message: string) => void }) {
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  const [pairing, setPairing] = useState<{ qr: PairingQr; known: Set<string> } | null>(null);
  const [joined, setJoined] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const active = useRef(false);

  const refresh = useCallback(() => {
    api.devices().then(setDevices, (failure: unknown) => onError(describe(failure)));
  }, [onError]);

  const start = useCallback(async () => {
    try {
      const known = new Set((await api.devices()).map((device) => device.id));
      const qr = await api.startPairing();
      active.current = true;
      setJoined(null);
      setPairing({ qr, known });
    } catch (failure) {
      onError(describe(failure));
    }
  }, [onError]);

  const stop = useCallback(() => {
    if (active.current) void api.cancelPairing().catch(() => undefined);
    active.current = false;
    setPairing(null);
  }, []);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => {
      refresh();
      setNow(Date.now());
    }, POLL);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (pairNow) void start();
  }, [pairNow, start]);

  useEffect(
    () => () => {
      if (active.current) void api.cancelPairing().catch(() => undefined);
    },
    [],
  );

  useEffect(() => {
    if (!pairing || !devices) return;
    const fresh = devices.find((device) => !pairing.known.has(device.id));
    if (fresh) {
      active.current = false;
      setPairing(null);
      setJoined(fresh.name);
    }
  }, [devices, pairing]);

  const remove = async (device: DeviceInfo) => {
    if (!window.confirm(t.confirmRemoveDevice(device.name))) return;
    try {
      await api.removeDevice(device.id);
      refresh();
    } catch (failure) {
      onError(describe(failure));
    }
  };

  const remaining = pairing ? pairing.qr.expires_at * 1000 - now : 0;
  return (
    <div className="devices">
      <header className="devices-header">
        <h1>{t.devices}</h1>
        {!pairing && (
          <button type="button" className="primary" onClick={() => void start()}>
            {t.connectPhone}
          </button>
        )}
      </header>

      {pairing && (
        <div className="pairing">
          {remaining > 0 ? (
            <>
              <img className="qr" src={`data:image/svg+xml;utf8,${encodeURIComponent(pairing.qr.svg)}`} alt={t.connectPhone} />
              <p>{t.scanHelp}</p>
              <p className="hint">{t.expiresIn(clock(remaining))}</p>
            </>
          ) : (
            <>
              <p>{t.expired}</p>
              <button type="button" className="primary" onClick={() => void start()}>
                {t.newCode}
              </button>
            </>
          )}
          <button type="button" className="link" onClick={stop}>
            {t.done}
          </button>
        </div>
      )}

      {joined && (
        <div className="pairing joined" role="status">
          <p>{t.deviceConnected(joined)}</p>
          <button type="button" className="link" onClick={() => setJoined(null)}>
            {t.done}
          </button>
        </div>
      )}

      {devices && devices.length === 0 && !pairing && <p className="hint empty-state">{t.noDevices}</p>}
      {devices && devices.length > 0 && (
        <ul className="device-list">
          {devices.map((device) => (
            <li key={device.id}>
              <div>
                <strong>{device.name}</strong>
                <span className={device.connected ? "status online" : "status"}>
                  {device.connected ? t.connected : t.lastConnected(ago(device.last_connected_at ?? device.paired_at, now))}
                </span>
              </div>
              <button type="button" onClick={() => void remove(device)}>
                {t.removeDevice}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
