import { ShieldWarningIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { useEffect, useMemo, useState } from "react";
import { Hint } from "@/features/inspector/Inspector";
import type { Button as Key } from "@/generated/Button";
import type { Config } from "@/generated/Config";
import type { ImportPreview } from "@/generated/ImportPreview";
import type { Platform } from "@/generated/Platform";
import type { Profile } from "@/generated/Profile";
import { api, describe, stagedImportImageUrl } from "@/lib/api";
import { t } from "@/lib/i18n";
import { applyImportDecisions, buttonAt, cellCount } from "@/lib/model";
import { Button } from "@/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/ui/dialog";
import { Input } from "@/ui/input";

function countProfileKeys(profile: Profile | null): number {
  if (!profile) return 0;
  const walk = (buttons: Key[]): number =>
    buttons.reduce((sum, button) => sum + 1 + (button.folder ? button.folder.pages.reduce((s, p) => s + walk(p.buttons), 0) : 0), 0);
  return profile.pages.reduce((sum, page) => sum + walk(page.buttons), 0);
}

export function ImportDialog(props: {
  preview: ImportPreview | null;
  platform: Platform;
  onCancel: (importId: string) => void;
  onImportProfile: (profile: Profile) => void;
  onImportBackup: (config: Config) => void;
  onError: (message: string) => void;
}) {
  const { preview, platform } = props;
  const [name, setName] = useState("");
  const [allowedIds, setAllowedIds] = useState<Set<string>>(() => new Set());
  const [remapHotkeys, setRemapHotkeys] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!preview) return;
    setName(preview.profile?.name ?? "");
    // All sensitive warnings (shell, unsafe_open, multiline_text, macos_shortcut) default unchecked.
    setAllowedIds(new Set());
    setRemapHotkeys(Boolean(preview.source_platform && preview.source_platform !== platform));
    setSubmitting(false);
  }, [preview, platform]);

  const warningButtonIds = useMemo(() => new Set(preview?.warnings.map((w) => w.button_id) ?? []), [preview]);

  if (!preview) return null;

  const isBackup = preview.kind === "full_backup" && preview.full_config !== null;
  const profile = preview.profile;
  const grid = preview.grid;
  const firstPage = profile?.pages[0];
  const keyCount = countProfileKeys(profile);
  const crossPlatform = Boolean(preview.source_platform && preview.source_platform !== platform);
  const platformLabel = (p: Platform) => (p === "macos" ? "Mac" : "Windows");

  const toggleAllowed = (buttonId: string) => {
    setAllowedIds((prev) => {
      const next = new Set(prev);
      if (next.has(buttonId)) next.delete(buttonId);
      else next.add(buttonId);
      return next;
    });
  };

  const handleClose = () => {
    if (submitting) return;
    const id = preview.import_id;
    void api.discardImport(id).catch(() => undefined);
    props.onCancel(id);
  };

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      const blocked = new Set([...warningButtonIds].filter((id) => !allowedIds.has(id)));
      const committed = preview.image_keys.length > 0 ? await api.commitImport(preview.import_id) : { images: {} };
      if (isBackup && preview.full_config) {
        const cleaned: Config = {
          ...preview.full_config,
          profiles: preview.full_config.profiles.map((p) =>
            applyImportDecisions(p, { blockedButtonIds: blocked, imageMap: committed.images }),
          ),
        };
        props.onImportBackup(cleaned);
      } else if (profile) {
        const finalized = applyImportDecisions(
          { ...profile, name: name.trim() || profile.name || t.newProfile, grid },
          {
            blockedButtonIds: blocked,
            imageMap: committed.images,
            remapHotkeys:
              crossPlatform && remapHotkeys && preview.source_platform
                ? { from: preview.source_platform, to: platform }
                : undefined,
          },
        );
        props.onImportProfile(finalized);
      }
    } catch (failure) {
      props.onError(describe(failure));
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={true} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="w-[min(460px,calc(100vw-32px))]">
        <div className="flex items-center gap-2">
          <SquaresFourIcon className="size-4.5 text-muted-foreground" />
          <DialogTitle>{isBackup ? t.importBackupTitle : t.importTitle}</DialogTitle>
        </div>

        <div className="grid max-h-[65vh] gap-4 overflow-y-auto pr-0.5">
          {isBackup ? (
            <div className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
              {t.importBackupWarning}
            </div>
          ) : (
            profile && (
              <>
                <div className="grid gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">{t.profileName}</span>
                    <span className="text-xs text-faint tabular-nums">
                      {t.importProfileMeta(keyCount, grid.columns, grid.rows)}
                    </span>
                  </div>
                  <Input value={name} onChange={(event) => setName(event.target.value)} aria-label={t.profileName} />
                </div>

                {/* Compact tactile deck preview */}
                <div className="rounded-xl bg-deck p-3 text-deck-foreground [color-scheme:dark]">
                  <div
                    className="grid gap-1.5"
                    style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))` }}
                  >
                    {Array.from({ length: cellCount(grid) }, (_, slot) => {
                      const button = buttonAt(firstPage, slot);
                      if (!button) {
                        return <div key={slot} className="aspect-square rounded-md bg-white/[0.04]" />;
                      }
                      const stagedImg =
                        button.icon?.type === "image" && preview.image_keys.includes(button.icon.path)
                          ? stagedImportImageUrl(preview.import_id, button.icon.path)
                          : null;
                      return (
                        <div
                          key={button.id}
                          className="relative flex aspect-square flex-col items-center justify-center overflow-hidden rounded-md px-1 text-center text-[10px] leading-tight font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.14)]"
                          style={{ backgroundColor: button.background_color ?? "#1F1F1F" }}
                          title={button.title}
                        >
                          {stagedImg && (
                            <img
                              src={stagedImg}
                              alt=""
                              className={cn(
                                "pointer-events-none object-cover",
                                button.icon?.type === "image" && button.icon.fill ? "absolute inset-0 size-full" : "mb-0.5 size-4 rounded-xs",
                              )}
                            />
                          )}
                          {button.icon?.type === "emoji" && <span className="text-sm leading-none">{button.icon.value}</span>}
                          <span className="relative z-10 line-clamp-2 w-full truncate">{button.title}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {(preview.skipped_actions > 0 || preview.skipped_dials > 0) && (
                  <Hint>{t.importElgatoSummary(preview.skipped_actions, preview.skipped_dials)}</Hint>
                )}

                {crossPlatform && preview.source_platform && (
                  <label className="flex items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={remapHotkeys}
                      onChange={(event) => setRemapHotkeys(event.currentTarget.checked)}
                      className="size-3.5 rounded accent-focus"
                    />
                    <span>{t.importRemapHotkeys(platformLabel(preview.source_platform), platformLabel(platform))}</span>
                  </label>
                )}
              </>
            )
          )}

          {preview.warnings.length > 0 && (
            <div className="grid gap-2 rounded-lg border border-warn/40 bg-warn/10 p-3">
              <div className="flex items-center gap-1.5 text-sm font-medium text-warn">
                <ShieldWarningIcon weight="fill" className="size-4 shrink-0" />
                <span>{t.importSecurityTitle}</span>
              </div>
              <Hint>{t.importSecurityHelp}</Hint>
              <div className="grid gap-1.5 pt-1">
                {preview.warnings.map((warning, index) => {
                  const checked = allowedIds.has(warning.button_id);
                  return (
                    <label
                      key={`${warning.button_id}-${index}`}
                      className="flex items-start gap-2 rounded-md bg-background/70 p-2 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAllowed(warning.button_id)}
                        className="mt-0.5 size-3.5 shrink-0 accent-focus"
                      />
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="flex items-center gap-1.5">
                          <span className="font-semibold text-foreground">{warning.button_title || t.untitled}</span>
                          <span className="rounded bg-warn/15 px-1.5 py-0.25 text-[10px] font-medium text-warn">
                            {t.warningKinds[warning.kind]}
                          </span>
                        </span>
                        <code className="break-all font-mono text-[11px] text-muted-foreground">{warning.detail}</code>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button size="sm" variant="ghost" disabled={submitting} onClick={handleClose}>
            {t.cancel}
          </Button>
          <Button size="sm" variant="primary" disabled={submitting} onClick={() => void handleConfirm()}>
            {isBackup ? t.importReplaceConfirm : t.importConfirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
