import { useCallback, useEffect, useRef, useState } from "react";
import { api, describe } from "./api";
import type { DeviceInfo } from "./generated/DeviceInfo";
import type { PairingQr } from "./generated/PairingQr";
import { lang, t } from "./i18n";
import { Dot, Hint } from "./Inspector";
import { Button } from "./ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "./ui/dialog";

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
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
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
    try {
      await api.removeDevice(device.id);
      refresh();
    } catch (failure) {
      onError(describe(failure));
    }
  };

  const remaining = pairing ? pairing.qr.expires_at * 1000 - now : 0;
  return (
    <div className="mx-auto grid max-w-xl gap-5 px-8 py-6">
      <header className="flex h-8 items-center justify-between">
        <h1 className="text-lg font-semibold">{t.devices}</h1>
        {!pairing && (
          <Button variant="primary" onClick={() => void start()}>
            {t.connectPhone}
          </Button>
        )}
      </header>

      {pairing && (
        <div className="grid justify-items-center gap-3 rounded-xl border px-6 py-8 text-center">
          {remaining > 0 ? (
            <>
              <img className="size-48 rounded-lg bg-white p-3" src={"data:image/svg+xml;utf8," + encodeURIComponent(pairing.qr.svg)} alt={t.connectPhone} />
              <p>{t.scanHelp}</p>
              <Hint className="tabular-nums">{t.expiresIn(clock(remaining))}</Hint>
            </>
          ) : (
            <>
              <p>{t.expired}</p>
              <Button variant="primary" onClick={() => void start()}>
                {t.newCode}
              </Button>
            </>
          )}
          <Button variant="ghost" onClick={stop}>
            {t.done}
          </Button>
        </div>
      )}

      {joined && (
        <div role="status" className="flex items-center gap-2.5 rounded-lg border px-3 py-2">
          <Dot on />
          {t.deviceConnected(joined)}
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setJoined(null)}>
            {t.done}
          </Button>
        </div>
      )}

      {devices && devices.length === 0 && !pairing && <Hint>{t.noDevices}</Hint>}
      {devices && devices.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {devices.map((device) => (
            <li key={device.id} className="flex items-center gap-3 px-3 py-2.5">
              <Dot on={device.connected} />
              <div className="grid min-w-0">
                <span className="truncate font-medium">{device.name}</span>
                <span className="text-sm text-muted-foreground">
                  {device.connected ? t.connected : t.lastConnected(ago(device.last_connected_at ?? device.paired_at, now))}
                </span>
              </div>
              <RemoveDevice name={device.name} onRemove={() => void remove(device)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The one confirmation in the editor: a removed phone can't come back with undo.
function RemoveDevice({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" className="ml-auto" />}>{t.removeDevice}</DialogTrigger>
      <DialogContent>
        <DialogTitle>{t.removeDeviceTitle(name)}</DialogTitle>
        <DialogDescription>{t.removeDeviceHelp}</DialogDescription>
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>{t.cancel}</DialogClose>
          <DialogClose render={<Button variant="destructive" />} onClick={onRemove}>
            {t.removeDevice}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
