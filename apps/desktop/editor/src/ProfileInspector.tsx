import { DotsThreeIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { Change } from "./document";
import type { Profile } from "./generated/Profile";
import { t } from "./i18n";
import { Hint, Inspector, InspectorBody, InspectorHeader, Section, TitleField } from "./Inspector";
import { duplicateProfile, removeProfile, updateProfile } from "./model";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

export function ProfileInspector(props: {
  profile: Profile;
  isDefault: boolean;
  canDelete: boolean;
  change: Change;
  onSelectProfile: (id: string) => void;
  onDeleted: () => void;
}) {
  const { profile, change } = props;
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <Inspector>
      <InspectorHeader>
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-secondary text-muted-foreground">
          <SquaresFourIcon className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <TitleField
            aria-label={t.profileName}
            placeholder={t.newProfile}
            value={profile.name}
            onChange={(event) => change((config) => updateProfile(config, profile.id, (current) => ({ ...current, name: event.target.value })), "profile:" + profile.id)}
          />
        </div>
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.moreActions} title={t.moreActions} />}>
            <DotsThreeIcon weight="bold" className="size-4" />
          </PopoverTrigger>
          <PopoverContent side="bottom" align="end" className="w-44 p-1">
            <div className="grid gap-0.5">
              {!props.isDefault && (
                <button
                  type="button"
                  className="flex h-7 w-full cursor-default items-center rounded-sm px-2 text-left text-sm hover:bg-secondary"
                  onClick={() => {
                    setMoreOpen(false);
                    change((config) => ({ ...config, default_profile_id: profile.id }));
                  }}
                >
                  {t.makeDefault}
                </button>
              )}
              <button
                type="button"
                className="flex h-7 w-full cursor-default items-center rounded-sm px-2 text-left text-sm hover:bg-secondary"
                onClick={() => {
                  setMoreOpen(false);
                  let made = "";
                  change((base) => {
                    const copy = duplicateProfile(base, profile.id, t.profileCopy(profile.name || t.newProfile));
                    made = copy?.id ?? "";
                    return copy?.config ?? null;
                  });
                  if (made) props.onSelectProfile(made);
                }}
              >
                {t.duplicate}
              </button>
              <div className="my-1 h-px bg-border" />
              <button
                type="button"
                disabled={!props.canDelete}
                className="flex h-7 w-full cursor-default items-center rounded-sm px-2 text-left text-sm text-destructive hover:bg-destructive-soft disabled:opacity-40"
                onClick={() => {
                  setMoreOpen(false);
                  change((config) => removeProfile(config, profile.id));
                  props.onDeleted();
                }}
              >
                {t.deleteProfile}
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </InspectorHeader>

      <InspectorBody>
        <Section title={t.defaultProfile}>
          {props.isDefault ? (
            <Hint className="text-xs">{t.isDefault}</Hint>
          ) : (
            <Button size="sm" className="w-fit" onClick={() => change((config) => ({ ...config, default_profile_id: profile.id }))}>
              {t.makeDefault}
            </Button>
          )}
        </Section>
      </InspectorBody>
    </Inspector>
  );
}
