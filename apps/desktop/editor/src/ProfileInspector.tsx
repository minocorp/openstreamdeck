import { PlusIcon, XIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { AppIcon, useInstalledApps } from "./apps";
import type { Change } from "./document";
import type { Profile } from "./generated/Profile";
import type { RunningApp } from "./generated/RunningApp";
import { t } from "./i18n";
import { Footer, Hint, Inspector, Section, TitleField } from "./Inspector";
import { removeProfile, updateProfile } from "./model";
import { Button } from "./ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

export function ProfileInspector(props: { profile: Profile; isDefault: boolean; canDelete: boolean; change: Change; onDeleted: () => void }) {
  const { profile, change } = props;
  const [running, setRunning] = useState<RunningApp[]>([]);
  const load = useCallback(() => api.apps().then(setRunning, () => setRunning([])), []);
  useEffect(() => {
    void load();
  }, [load]);
  const installed = useInstalledApps();
  const apps = profile.auto_switch?.apps ?? [];
  // Running apps first, then everything installed, once each.
  const known = useMemo(() => {
    const byBundle = new Map<string, Choice>();
    for (const app of running) byBundle.set(app.bundle_id, { bundle_id: app.bundle_id, name: app.name });
    for (const app of installed) byBundle.set(app.bundle_id, { ...byBundle.get(app.bundle_id), bundle_id: app.bundle_id, name: byBundle.get(app.bundle_id)?.name ?? app.name, path: app.path });
    return byBundle;
  }, [running, installed]);
  const nameOf = (bundleId: string) => known.get(bundleId)?.name ?? bundleId;
  const pathOf = (bundleId: string) => known.get(bundleId)?.path;
  const setApps = (next: string[]) =>
    change((config) => updateProfile(config, profile.id, (current) => ({ ...current, auto_switch: next.length ? { apps: next } : undefined })));

  return (
    <Inspector>
      <TitleField
        aria-label={t.profileName}
        placeholder={t.newProfile}
        value={profile.name}
        onChange={(event) => change((config) => updateProfile(config, profile.id, (current) => ({ ...current, name: event.target.value })), "profile:" + profile.id)}
      />

      <Section title={t.autoSwitch}>
        <Hint>{t.autoSwitchHelp}</Hint>
        {apps.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {apps.map((bundleId) => (
              <li key={bundleId} className="flex h-6 items-center gap-1.5 rounded-md bg-secondary pr-0.5 pl-1.5 text-sm">
                {pathOf(bundleId) && <AppIcon path={pathOf(bundleId) ?? ""} className="size-4" />}
                <span title={bundleId}>{nameOf(bundleId)}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-5"
                  aria-label={t.removeApp(nameOf(bundleId))}
                  onClick={() => setApps(apps.filter((app) => app !== bundleId))}
                >
                  <XIcon className="size-3" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <AddApp choices={[...known.values()].filter((app) => !apps.includes(app.bundle_id))} onOpen={load} onAdd={(bundleId) => setApps([...apps, bundleId])} />
      </Section>

      <Section title={t.defaultProfile}>
        {props.isDefault ? (
          <Hint>{t.isDefault}</Hint>
        ) : (
          <Button className="w-fit" onClick={() => change((config) => ({ ...config, default_profile_id: profile.id }))}>
            {t.makeDefault}
          </Button>
        )}
      </Section>

      <Footer>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 text-muted-foreground"
          disabled={!props.canDelete}
          onClick={() => {
            change((config) => removeProfile(config, profile.id));
            props.onDeleted();
          }}
        >
          {t.deleteProfile}
        </Button>
      </Footer>
    </Inspector>
  );
}

type Choice = { bundle_id: string; name: string; path?: string };

function AddApp({ choices, onOpen, onAdd }: { choices: Choice[]; onOpen: () => void; onAdd: (bundleId: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) onOpen();
      }}
    >
      <PopoverTrigger render={<Button size="sm" className="w-fit" />}>
        <PlusIcon />
        {t.addApp}
      </PopoverTrigger>
      <PopoverContent className="w-72">
        <Command>
          <CommandInput placeholder={t.searchApps} autoFocus />
          <CommandList className="mt-1">
            <CommandEmpty>{t.noApps}</CommandEmpty>
            {choices.map((app) => (
              <CommandItem
                key={app.bundle_id}
                value={app.name + " " + app.bundle_id}
                onSelect={() => {
                  setOpen(false);
                  onAdd(app.bundle_id);
                }}
              >
                {app.path ? <AppIcon path={app.path} /> : <span className="size-4 shrink-0" />}
                <span className="truncate">{app.name}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
