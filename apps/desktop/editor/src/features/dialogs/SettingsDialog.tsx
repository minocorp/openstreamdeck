import { DownloadSimpleIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { DeckMark } from "@/features/chrome/DeckMark";
import { Hint } from "@/features/inspector/Inspector";
import type { Config } from "@/generated/Config";
import type { Platform } from "@/generated/Platform";
import { t } from "@/lib/i18n";
import { Button, buttonVariants } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from "@/ui/dialog";
import { Tabs, TabsList, TabsTab } from "@/ui/tabs";

export type ThemeChoice = "system" | "light" | "dark";

function isValidConfigImport(value: unknown): value is Config {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<Config>;
  if (typeof candidate.version !== "number" || typeof candidate.default_profile_id !== "string") return false;
  if (!Array.isArray(candidate.profiles) || candidate.profiles.length === 0) return false;
  if (!candidate.grid || typeof candidate.grid.columns !== "number" || typeof candidate.grid.rows !== "number") return false;
  return candidate.profiles.every(
    (profile) => profile && typeof profile === "object" && typeof profile.id === "string" && Array.isArray(profile.pages),
  );
}

export function SettingsDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: Config;
  platform: Platform;
  theme: ThemeChoice;
  onTheme: (theme: ThemeChoice) => void;
  opensAtLogin: boolean;
  onOpensAtLogin: (enabled: boolean) => void;
  canPostEvents: boolean;
  onRequestPermission: () => void;
  onImport: (config: Config) => void;
  onError: (message: string) => void;
}) {
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(props.config, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "openstreamdeck-config.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isValidConfigImport(parsed)) {
        props.onError(t.importFailed);
        return;
      }
      props.onImport(parsed);
      props.onOpenChange(false);
    } catch {
      props.onError(t.importFailed);
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <div className="flex items-center gap-2">
          <DeckMark className="size-5" />
          <DialogTitle>{t.settings}</DialogTitle>
        </div>

        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">{t.appearance}</span>
            <Tabs value={props.theme} onValueChange={(value) => props.onTheme(value as ThemeChoice)}>
              <TabsList>
                <TabsTab value="system">{t.themeSystem}</TabsTab>
                <TabsTab value="light">{t.themeLight}</TabsTab>
                <TabsTab value="dark">{t.themeDark}</TabsTab>
              </TabsList>
            </Tabs>
          </div>

          <div className="flex items-center justify-between gap-4 border-t pt-4">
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
              <Button size="sm" onClick={exportJson}>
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
                    void importJson(file);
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
