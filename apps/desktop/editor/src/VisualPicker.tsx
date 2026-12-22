import { UploadSimpleIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { useState } from "react";
import { api, describe } from "./api";
import { AppIcon } from "./apps";
import { EmojiPicker } from "./EmojiPicker";
import type { Button } from "./generated/Button";
import type { Icon } from "./generated/Icon";
import type { Platform } from "./generated/Platform";
import { t } from "./i18n";
import { IconPicker } from "./IconPicker";
import { Button as UIButton, buttonVariants } from "./ui/button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "./ui/tabs";

type VisualTab = "builtin" | "emoji" | "image" | "app_icon";

export function VisualPicker(props: {
  button: Button;
  platform: Platform;
  canAppIcon: boolean;
  target: string;
  onIcon: (icon: Icon | undefined) => void;
  onError: (message: string) => void;
}) {
  const { button, platform, canAppIcon, target, onIcon, onError } = props;
  const initial: VisualTab =
    button.icon?.type === "emoji"
      ? "emoji"
      : button.icon?.type === "image"
        ? "image"
        : button.icon?.type === "app_icon" && canAppIcon
          ? "app_icon"
          : "builtin";
  const [tab, setTab] = useState<VisualTab>(initial);

  const uploadImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { path, opaque } = await api.upload(file);
      onIcon({ type: "image", path, fill: opaque });
      setTab("image");
    } catch (failure) {
      onError(describe(failure));
    }
  };

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <Tabs value={tab} onValueChange={(value) => setTab(value as VisualTab)} className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <TabsList className="h-7 flex-1">
              <TabsTab value="builtin">{t.icon}</TabsTab>
              <TabsTab value="emoji">{t.emoji}</TabsTab>
              <TabsTab value="image">{t.picture}</TabsTab>
              {canAppIcon && <TabsTab value="app_icon">{t.appIcon}</TabsTab>}
            </TabsList>
            {button.icon && (
              <UIButton variant="ghost" size="sm" className="shrink-0 text-muted-foreground" onClick={() => onIcon(undefined)}>
                {t.clear}
              </UIButton>
            )}
          </div>

          <TabsPanel value="builtin" className="pt-2.5">
            <IconPicker button={button} onPick={(name) => onIcon({ type: "builtin", name })} />
          </TabsPanel>

          <TabsPanel value="emoji" className="pt-2.5">
            <EmojiPicker value={button.icon?.type === "emoji" ? button.icon.value : ""} onPick={(value) => onIcon(value ? { type: "emoji", value } : undefined)} />
          </TabsPanel>

          <TabsPanel value="image" className="grid gap-3 pt-2.5">
            <label className="grid cursor-default place-items-center gap-2 rounded-lg border border-dashed border-input-hover bg-code px-4 py-5 text-center transition-colors hover:bg-secondary">
              <input type="file" accept="image/*" className="sr-only" onChange={(event) => void uploadImage(event.target.files?.[0])} />
              <UploadSimpleIcon className="size-5 text-muted-foreground" />
              <span className={buttonVariants({ size: "sm" })}>{t.chooseFile}</span>
              <span className="text-xs text-muted-foreground">{platform === "windows" ? t.pasteImageHintWin : t.pasteImageHint}</span>
            </label>

            {button.icon?.type === "image" && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={cn(
                    "grid cursor-default justify-items-center gap-1.5 rounded-lg border p-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus/45",
                    button.icon.fill ? "border-focus bg-focus-soft text-focus" : "bg-field text-muted-foreground hover:bg-secondary hover:text-foreground",
                  )}
                  onClick={() => button.icon?.type === "image" && onIcon({ ...button.icon, fill: true })}
                >
                  <span className="grid size-8 place-items-center overflow-hidden rounded-[22.37%] bg-current/25">
                    <span className="size-full bg-current/45" />
                  </span>
                  <span>{t.fillKey}</span>
                </button>
                <button
                  type="button"
                  className={cn(
                    "grid cursor-default justify-items-center gap-1.5 rounded-lg border p-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus/45",
                    !button.icon.fill ? "border-focus bg-focus-soft text-focus" : "bg-field text-muted-foreground hover:bg-secondary hover:text-foreground",
                  )}
                  onClick={() => button.icon?.type === "image" && onIcon({ ...button.icon, fill: false })}
                >
                  <span className="grid size-8 place-items-center rounded-[22.37%] bg-deck">
                    <span className="size-4 rounded-xs bg-current/70" />
                  </span>
                  <span>{t.centerIcon}</span>
                </button>
              </div>
            )}
          </TabsPanel>

          {canAppIcon && (
            <TabsPanel value="app_icon" className="flex items-center gap-3 pt-2.5">
              {target && <AppIcon path={target} className="size-10" />}
              <UIButton size="sm" onClick={() => onIcon({ type: "app_icon" })}>
                {t.useAppIcon}
              </UIButton>
            </TabsPanel>
          )}
        </Tabs>
      </div>
    </div>
  );
}
