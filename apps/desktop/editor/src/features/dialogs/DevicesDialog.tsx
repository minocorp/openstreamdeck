import { useCallback, useEffect, useRef, useState } from "react";
import { DeckMark } from "@/features/chrome/DeckMark";
import { Dot, Hint } from "@/features/inspector/Inspector";
import type { DeviceInfo } from "@/generated/DeviceInfo";
import type { PairingQr } from "@/generated/PairingQr";
import type { Platform } from "@/generated/Platform";
import { api, describe } from "@/lib/api";
import { lang, t } from "@/lib/i18n";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "@/ui/dialog";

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

export function DevicesDialog(props: {
  open: boolean;
  pairNow: boolean;
  platform: Platform;
  devices: DeviceInfo[];
  onRefresh: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const { open, pairNow, devices, onRefresh, onOpenChange } = props;
  const [error, setError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<{ qr: PairingQr; known: Set<string> } | null>(null);
  const [starting, setStarting] = useState(false);
  const [joined, setJoined] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const active = useRef(false);
  const content = useRef<HTMLDivElement>(null);

  const start = useCallback(async () => {
    setStarting(true);
    setError(null);
    try {
      const known = new Set((await api.devices()).map((device) => device.id));
      const qr = await api.startPairing();
      active.current = true;
      setNow(Date.now());
      setJoined(null);
      setPairing({ qr, known });
    } catch (failure) {
      setError(describe(failure));
    } finally {
      setStarting(false);
    }
  }, []);

  const stop = useCallback(() => {
    if (active.current) void api.cancelPairing().catch(() => undefined);
    active.current = false;
    setPairing(null);
  }, []);

  useEffect(() => () => stop(), [stop]);

  useEffect(() => {
    if (!open) {
      stop();
      setJoined(null);
      setError(null);
      return;
    }
    setNow(Date.now());
    onRefresh();
    if (pairNow) void start();
  }, [open, pairNow, onRefresh, start, stop]);

  useEffect(() => {
    if (!open || !pairing) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, pairing]);

  useEffect(() => {
    if (!pairing) return;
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
      onRefresh();
    } catch (failure) {
      setError(describe(failure));
    }
  };

  const remaining = pairing ? pairing.qr.expires_at * 1000 - now : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ref={content} initialFocus={content} className="w-[min(420px,calc(100vw-32px))]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <DeckMark className="size-5" />
            <DialogTitle>{t.devices}</DialogTitle>
          </div>
          {!pairing && (
            <Button variant="primary" size="sm" disabled={starting} onClick={() => void start()}>
              {t.connectPhone}
            </Button>
          )}
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {pairing && (
          <div className="grid justify-items-center gap-2 rounded-lg border bg-canvas px-5 py-5 text-center">
            {remaining > 0 ? (
              <>
                <img className="size-40 rounded-lg bg-white p-2" src={"data:image/svg+xml;utf8," + encodeURIComponent(pairing.qr.svg)} alt={t.connectPhone} />
                <p className="text-sm">{t.scanHelp}</p>
                <Hint className="tabular-nums">{t.expiresIn(clock(remaining))}</Hint>
              </>
            ) : (
              <>
                <p className="text-sm">{t.expired}</p>
                <Button variant="primary" size="sm" disabled={starting} onClick={() => void start()}>
                  {t.newCode}
                </Button>
              </>
            )}
            {props.platform === "windows" && <Hint className="text-xs">{t.firewallHelp}</Hint>}
            <Button variant="ghost" size="sm" onClick={stop}>
              {t.cancel}
            </Button>
          </div>
        )}

        {joined && (
          <div role="status" className="flex items-center gap-2 rounded-md border bg-secondary px-3 py-2 text-sm">
            <Dot on />
            <span>{t.deviceConnected(joined)}</span>
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setJoined(null)}>
              {t.done}
            </Button>
          </div>
        )}

        {devices.length === 0 && !pairing && <Hint>{t.noDevices}</Hint>}
        {devices.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {devices.map((device) => (
              <li key={device.id} className="flex items-center gap-3 px-3 py-2.5">
                <Dot on={device.connected} />
                <div className="grid min-w-0 flex-1">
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

        {(pairing || devices.length === 0) && <GetApp />}

        <DialogFooter>
          <DialogClose render={<Button size="sm" />}>{t.done}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const DOWNLOADS = [
  { label: "openstreamdeck.com", url: "https://openstreamdeck.com/#download" },
  { label: "App Store", url: "https://apps.apple.com/app/id6849752879" },
  { label: "Android", url: "https://openstreamdeck.com/download/android" },
];

// Links, not another QR code: a phone camera pointed at the dialog has one code to find, the pairing one.
function GetApp() {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
      <span className="text-muted-foreground">{t.getApp}</span>
      {DOWNLOADS.map(({ label, url }) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noreferrer"
          className="rounded-xs text-focus underline-offset-3 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus/45"
        >
          {label}
        </a>
      ))}
    </div>
  );
}

function RemoveDevice({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="destructive-ghost" size="sm" />}>{t.removeDevice}</DialogTrigger>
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
