import { DotsThreeIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { Hint, Inspector, InspectorBody, InspectorHeader, Section, TitleField } from "@/features/inspector/Inspector";
import type { Profile } from "@/generated/Profile";
import type { Change } from "@/lib/document";
import { t } from "@/lib/i18n";
import { duplicateProfile, removeProfile, updateProfile } from "@/lib/model";
import { Button } from "@/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/ui/dropdown-menu";

export function ProfileInspector(props: {
  profile: Profile;
  isDefault: boolean;
  canDelete: boolean;
  change: Change;
  onSelectProfile: (id: string) => void;
  onExportProfile: (id: string) => void;
  onCopyShareLink: (id: string) => void;
  onDeleted: () => void;
}) {
  const { profile, change } = props;

  const duplicate = () => {
    let made = "";
    change((base) => {
      const copy = duplicateProfile(base, profile.id, t.profileCopy(profile.name || t.newProfile));
      made = copy?.id ?? "";
      return copy?.config ?? null;
    });
    if (made) props.onSelectProfile(made);
  };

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
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.moreActions} title={t.moreActions} />}>
            <DotsThreeIcon weight="bold" className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {!props.isDefault && (
              <DropdownMenuItem onClick={() => change((config) => ({ ...config, default_profile_id: profile.id }))}>
                {t.makeDefault}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={duplicate}>{t.duplicate}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => props.onExportProfile(profile.id)}>{t.exportProfile}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => props.onCopyShareLink(profile.id)}>{t.copyShareLink}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              disabled={!props.canDelete}
              onClick={() => {
                change((config) => removeProfile(config, profile.id));
                props.onDeleted();
              }}
            >
              {t.deleteProfile}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
