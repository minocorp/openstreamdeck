import { DndContext, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { PlusIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { AppIcon, useInstalledApps } from "./apps";
import type { Change } from "./document";
import type { Config } from "./generated/Config";
import type { DeviceInfo } from "./generated/DeviceInfo";
import type { Profile } from "./generated/Profile";
import { t } from "./i18n";
import { Dot } from "./Inspector";
import { duplicateProfile, moveProfile, removeProfile, updateProfile } from "./model";
import { Button } from "./ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "./ui/context-menu";
import { fieldClass } from "./ui/input";

const POLL = 3000;
const row = "relative flex h-7 w-full items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/40";
const current = "bg-accent hover:bg-accent";
const before = "before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded-full before:bg-primary";
const after = "after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary";

export function Sidebar(props: {
  config: Config;
  current: string | null;
  change: Change;
  onProfile: (id: string) => void;
  onAddProfile: () => void;
  onDevices: () => void;
}) {
  const { config, change } = props;
  const apps = useInstalledApps();
  const paths = useMemo(() => new Map(apps.map((app) => [app.bundle_id, app.path])), [apps]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const [dragging, setDragging] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<Profile | null>(null);

  const end = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const to = over?.data.current?.index as number | undefined;
    const from = config.profiles.findIndex((profile) => profile.id === active.id);
    if (to === undefined || from < 0) return;
    change((base) => moveProfile(base, String(active.id), to > from ? to + 1 : to));
  };

  const rename = (id: string, name: string) => change((base) => updateProfile(base, id, (profile) => ({ ...profile, name })), "profile:" + id);

  return (
    <aside className="flex min-h-0 flex-col border-r bg-background px-2.5 py-3">
      <div className="flex h-7 items-center justify-between pl-2">
        <h2 className="text-sm font-semibold text-muted-foreground">{t.profiles}</h2>
        <Button variant="ghost" size="icon-sm" aria-label={t.addProfile} title={t.addProfile} onClick={props.onAddProfile}>
          <PlusIcon />
        </Button>
      </div>
      <ContextMenu>
        <ContextMenuTrigger
          className="mt-1 min-h-0 flex-1 overflow-y-auto"
          onContextMenuCapture={(event) => {
            const id = (event.target as Element).closest("[data-profile]")?.getAttribute("data-profile");
            setMenu(config.profiles.find((profile) => profile.id === id) ?? null);
          }}
        >
          <DndContext
            sensors={sensors}
            collisionDetection={pointerWithin}
            onDragStart={({ active }) => setDragging(config.profiles.findIndex((profile) => profile.id === active.id))}
            onDragEnd={end}
            onDragCancel={() => setDragging(null)}
          >
            <ul className="grid gap-px">
              {config.profiles.map((profile, index) => (
                <ProfileRow
                  key={profile.id}
                  profile={profile}
                  index={index}
                  dragging={dragging}
                  current={profile.id === props.current}
                  isDefault={profile.id === config.default_profile_id}
                  appPath={profile.auto_switch?.apps.map((bundle) => paths.get(bundle)).find((path) => path !== undefined)}
                  renaming={renaming === profile.id}
                  onClick={() => props.onProfile(profile.id)}
                  onRename={() => setRenaming(profile.id)}
                  onRenamed={(name) => {
                    setRenaming(null);
                    if (name !== null && name !== profile.name) rename(profile.id, name);
                  }}
                />
              ))}
            </ul>
          </DndContext>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menu ? (
            <>
              <ContextMenuItem onClick={() => setRenaming(menu.id)}>{t.rename}</ContextMenuItem>
              <ContextMenuItem
                onClick={() => {
                  let made = "";
                  change((base) => {
                    const copy = duplicateProfile(base, menu.id, t.profileCopy(menu.name || t.newProfile));
                    made = copy?.id ?? "";
                    return copy?.config ?? null;
                  });
                  if (made) props.onProfile(made);
                }}
              >
                {t.duplicate}
              </ContextMenuItem>
              <ContextMenuItem disabled={menu.id === config.default_profile_id} onClick={() => change((base) => ({ ...base, default_profile_id: menu.id }))}>
                {t.makeDefault}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem disabled={config.profiles.length < 2} onClick={() => change((base) => removeProfile(base, menu.id))}>
                {t.deleteProfile}
              </ContextMenuItem>
            </>
          ) : (
            <ContextMenuItem onClick={props.onAddProfile}>{t.addProfile}</ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
      <Phone current={props.current === null} onClick={props.onDevices} />
    </aside>
  );
}

function ProfileRow(props: {
  profile: Profile;
  index: number;
  dragging: number | null;
  current: boolean;
  isDefault: boolean;
  appPath: string | undefined;
  renaming: boolean;
  onClick: () => void;
  onRename: () => void;
  onRenamed: (name: string | null) => void;
}) {
  const { profile, index, dragging } = props;
  const drag = useDraggable({ id: profile.id, disabled: props.renaming });
  const drop = useDroppable({ id: "profile-" + index, data: { index } });
  const over = drop.isOver && dragging !== null && dragging !== index;
  if (props.renaming) {
    return (
      <li>
        <input
          autoFocus
          aria-label={t.profileName}
          className={cn(fieldClass, "h-7 px-2")}
          defaultValue={profile.name}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === "Enter") props.onRenamed(event.currentTarget.value);
            if (event.key === "Escape") props.onRenamed(null);
          }}
          onBlur={(event) => props.onRenamed(event.currentTarget.value)}
        />
      </li>
    );
  }
  return (
    <li ref={drop.setNodeRef}>
      <button
        {...drag.attributes}
        {...drag.listeners}
        ref={drag.setNodeRef}
        type="button"
        data-profile={profile.id}
        className={cn(row, props.current && current, drag.isDragging && "opacity-40", over && (index > (dragging ?? 0) ? after : before))}
        aria-current={props.current ? "page" : undefined}
        onClick={props.onClick}
        onDoubleClick={props.onRename}
      >
        <span className="truncate">{profile.name || t.newProfile}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {props.appPath && <AppIcon path={props.appPath} className="size-3.5" />}
          {props.isDefault && <span className="text-xs text-faint">{t.defaultProfile}</span>}
        </span>
      </button>
    </li>
  );
}

function Phone({ current: active, onClick }: { current: boolean; onClick: () => void }) {
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  useEffect(() => {
    const load = () => api.devices().then(setDevices, () => setDevices([]));
    load();
    const timer = window.setInterval(load, POLL);
    return () => window.clearInterval(timer);
  }, []);
  const device = devices.find((candidate) => candidate.connected) ?? devices[0];
  return (
    <button type="button" className={cn(row, "mt-2", active && current)} aria-current={active ? "page" : undefined} onClick={onClick}>
      {device ? (
        <>
          <Dot on={device.connected} />
          <span className="truncate">{device.name}</span>
          <span className="ml-auto shrink-0 text-sm text-faint">{device.connected ? t.connected : t.notConnected}</span>
        </>
      ) : (
        <span className="truncate">{t.connectPhone}</span>
      )}
    </button>
  );
}
