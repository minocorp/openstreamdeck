import { GlobeIcon, PencilSimpleIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { AppIcon } from "@/features/pickers/AppIcon";
import { AppPickerPopover } from "@/features/pickers/AppPickerPopover";
import type { InstalledApp } from "@/generated/InstalledApp";
import type { Platform } from "@/generated/Platform";
import { displayName, isUrl, shortPath } from "@/lib/apps";
import { t } from "@/lib/i18n";
import { Button as UIButton } from "@/ui/button";
import { Input } from "@/ui/input";

export function OpenField({
  target,
  platform,
  installed,
  autoFocus,
  onChange,
  onPickApp,
  onPick,
}: {
  target: string;
  platform: Platform;
  installed: InstalledApp[];
  autoFocus: boolean;
  onChange: (target: string) => void;
  onPickApp: (app: InstalledApp) => void;
  onPick: (kind: "target" | "folder") => void;
}) {
  const [typing, setTyping] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);

  const actions = (
    <div className="flex gap-1.5">
      <AppPickerPopover apps={installed} open={appsOpen} onOpenChange={setAppsOpen} onPick={onPickApp} />
      <UIButton size="sm" className="flex-1" onClick={() => onPick("target")}>
        {t.choose}
      </UIButton>
      {platform === "windows" && (
        <UIButton size="sm" onClick={() => onPick("folder")}>
          {t.actions.folder}
        </UIButton>
      )}
    </div>
  );

  if (target !== "" && !isUrl(target) && !typing) {
    return (
      <div className="grid gap-2">
        <div className="flex items-center gap-2 rounded-lg border border-input bg-field p-2 shadow-control" title={target}>
          <AppIcon path={target} className="size-7" />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className="truncate text-sm font-semibold">{displayName(target, installed)}</span>
            <span className="truncate font-mono text-xs text-faint">{shortPath(target)}</span>
          </div>
          <UIButton variant="ghost" size="icon-sm" aria-label={t.editPath} title={t.editPath} onClick={() => setTyping(true)}>
            <PencilSimpleIcon className="size-3.5" />
          </UIButton>
          <UIButton
            variant="ghost"
            size="icon-sm"
            aria-label={t.clear}
            title={t.clear}
            onClick={() => {
              setTyping(true);
              onChange("");
            }}
          >
            <XIcon className="size-3" />
          </UIButton>
        </div>
        {actions}
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <GlobeIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
          <Input
            className="pl-7"
            aria-label={t.actions.open}
            placeholder={t.openPlaceholder}
            value={target}
            spellCheck={false}
            autoFocus={autoFocus || typing}
            onChange={(event) => {
              setTyping(true);
              onChange(event.target.value);
            }}
            onBlur={() => setTyping(false)}
            onKeyDown={(event) => {
              if (event.key === "Enter") setTyping(false);
            }}
          />
        </div>
      </div>
      {actions}
    </div>
  );
}
