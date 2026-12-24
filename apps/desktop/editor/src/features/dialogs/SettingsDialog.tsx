import { DownloadSimpleIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { DeckMark } from "@/features/chrome/DeckMark";
import { Hint } from "@/features/inspector/Inspector";
import type { Platform } from "@/generated/Platform";
import { api, describe } from "@/lib/api";
import { parseBackup, type Backup } from "@/lib/backup";
import { t } from "@/lib/i18n";
import { Button, buttonVariants } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from "@/ui/dialog";

export function SettingsDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  platform: Platform;
  opensAtLogin: boolean;
  onOpensAtLogin: (enabled: boolean) => void;
  canPostEvents: boolean;
  onRequestPermission: () => void;
  onExported: () => void;
  onImport: (backup: Backup) => void;
  onError: (message: string) => void;
}) {
  const exportBackup = async () => {
    try {
      const blob = new Blob([JSON.stringify(await api.backup(), null, 2) + "\n"], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "openstreamdeck-backup.json";
      link.click();
      URL.revokeObjectURL(url);
      props.onExported();
      props.onOpenChange(false);
    } catch (failure) {
      props.onError(describe(failure));
    }
  };

  const importBackup = async (file: File | undefined) => {
    if (!file) return;
    const backup = parseBackup(await file.text());
    if (!backup) {
      props.onError(t.importFailed);
      return;
    }
    props.onImport(backup);
    props.onOpenChange(false);
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <div className="flex items-center gap-2">
          <DeckMark className="size-5" />
          <DialogTitle>{t.settings}</DialogTitle>
        </div>

        <div className="grid gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="grid gap-0.5">
              <span className="text-sm font-medium">{t.openAtLogin}</span>
              <Hint>{props.platform === "windows" ? t.openAtLoginHelpWin : t.openAtLoginHelp}</Hint>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={props.opensAtLogin}
              aria-label={t.openAtLogin}
              className={cn(
                "relative inline-flex h-5.5 w-9.5 shrink-0 cursor-default items-center rounded-full p-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus/45",
                props.opensAtLogin ? "bg-focus" : "bg-input-hover",
              )}
              onClick={() => props.onOpensAtLogin(!props.opensAtLogin)}
            >
              <span
                className={cn(
                  "block size-4.5 rounded-full bg-white shadow-control transition-transform duration-150",
                  props.opensAtLogin ? "translate-x-4" : "translate-x-0",
                )}
              />
            </button>
          </div>

          {!props.canPostEvents && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-warn/40 bg-warn/10 p-3">
              <div className="grid gap-0.5">
                <span className="text-sm font-medium text-warn">{t.permissionNeeded}</span>
                <Hint>{t.permissionHelp}</Hint>
              </div>
              <Button size="sm" onClick={props.onRequestPermission}>
                {t.allowPermission}
              </Button>
            </div>
          )}

          <div className="grid gap-2.5 border-t pt-4">
            <div className="grid gap-0.5">
              <span className="text-sm font-medium">{t.backup}</span>
              <Hint>{t.backupHelp}</Hint>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => void exportBackup()}>
                <DownloadSimpleIcon />
                {t.exportBackup}
              </Button>
              <label
                className={buttonVariants({
                  size: "sm",
                  className: "cursor-default has-focus-visible:ring-2 has-focus-visible:ring-focus/45",
                })}
              >
                <input
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    void importBackup(file);
                  }}
                />
                <UploadSimpleIcon />
                {t.importBackup}
              </label>
            </div>
          </div>
        </div>

        <DialogFooter>
          <DialogClose render={<Button size="sm" />}>{t.done}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
