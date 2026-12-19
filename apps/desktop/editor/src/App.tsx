import { useCallback, useEffect, useState } from "react";
import { launch } from "./api";
import { Deck } from "./Deck";
import { Devices } from "./Devices";
import { useDocument } from "./document";
import { t } from "./i18n";
import { KeyInspector } from "./KeyInspector";
import { addButton, addPage, addProfile, findButton, moveButton, pagesAt, profileOf, removePage, type Place } from "./model";
import { ProfileInspector } from "./ProfileInspector";
import { Sidebar } from "./Sidebar";

type Screen = { kind: "profile"; place: Place; page: number } | { kind: "devices"; pairNow: boolean };

export function App() {
  const { config, previews, desktopName, error, setError, change, undo, redo } = useDocument();
  const [screen, setScreen] = useState<Screen | null>(
    launch.screen === "pair" || launch.screen === "devices" ? { kind: "devices", pairNow: launch.screen === "pair" } : null,
  );
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const showProfile = useCallback((profileId: string) => {
    setScreen({ kind: "profile", place: { profileId, folders: [] }, page: 0 });
    setSelected(null);
  }, []);

  if (!config) {
    return <main className="loading">{error && <p className="banner">{error}</p>}</main>;
  }

  const fallback: Screen = { kind: "profile", place: { profileId: config.default_profile_id, folders: [] }, page: 0 };
  let current = screen ?? fallback;
  if (current.kind === "profile" && !pagesAt(config, current.place)) {
    current = profileOf(config, current.place.profileId) ? { ...current, place: { ...current.place, folders: [] }, page: 0 } : fallback;
  }

  const banner = error && (
    <div className="banner" role="alert">
      <span>{error}</span>
      <button type="button" className="link" onClick={() => setError(null)}>
        {t.dismiss}
      </button>
    </div>
  );

  const sidebar = (
    <Sidebar
      config={config}
      desktopName={desktopName}
      current={current.kind === "profile" ? current.place.profileId : null}
      onProfile={showProfile}
      onAddProfile={() => {
        let created = "";
        change((base) => {
          const result = addProfile(base, t.newProfile);
          created = result.id;
          return result.config;
        });
        if (created) showProfile(created);
      }}
      onDevices={() => {
        setScreen({ kind: "devices", pairNow: false });
        setSelected(null);
      }}
    />
  );

  if (current.kind === "devices") {
    return (
      <div className="app wide">
        {sidebar}
        <main className="content plain">
          {banner}
          <Devices pairNow={current.pairNow} onError={setError} />
        </main>
      </div>
    );
  }

  const { place } = current;
  const profile = profileOf(config, place.profileId);
  const pages = pagesAt(config, place) ?? [];
  const page = Math.min(current.page, pages.length - 1);
  const go = (next: Partial<{ place: Place; page: number }>) => setScreen({ kind: "profile", place, page, ...next });
  const trail = [profile?.name ?? "", ...place.folders.map((id) => findButton(config, id)?.title || t.actions.folder)];
  const button = selected ? findButton(config, selected) : undefined;

  return (
    <div className="app">
      {sidebar}
      <main className="content">
        {banner}
        <Deck
          trail={trail}
          inFolder={place.folders.length > 0}
          pages={pages}
          page={page}
          previews={previews}
          selected={button ? button.id : null}
          onSelect={setSelected}
          onAdd={() => {
            let created = "";
            change((base) => {
              const result = addButton(base, place, page);
              created = result?.id ?? "";
              return result?.config ?? null;
            });
            if (created) setSelected(created);
          }}
          onOpen={(id) => {
            go({ place: { ...place, folders: [...place.folders, id] }, page: 0 });
            setSelected(null);
          }}
          onTrail={(depth) => {
            go({ place: { ...place, folders: place.folders.slice(0, depth) }, page: 0 });
            setSelected(null);
          }}
          onPage={(next) => go({ page: next })}
          onAddPage={() => {
            change((base) => addPage(base, place));
            go({ page: pages.length });
          }}
          onRemovePage={() => {
            change((base) => removePage(base, place, page));
            go({ page: Math.max(0, page - 1) });
          }}
          onMove={(from, target) => change((base) => moveButton(base, place, from, target))}
        />
      </main>
      <aside className="inspector" aria-label={button ? t.name : t.profileName}>
        {button ? (
          <KeyInspector
            key={button.id}
            button={button}
            change={change}
            onOpenFolder={(id) => {
              go({ place: { ...place, folders: [...place.folders, id] }, page: 0 });
              setSelected(null);
            }}
            onDeleted={() => setSelected(null)}
            onError={setError}
          />
        ) : (
          profile && (
            <ProfileInspector
              key={profile.id}
              profile={profile}
              isDefault={profile.id === config.default_profile_id}
              canDelete={config.profiles.length > 1}
              change={change}
              onDeleted={() => setScreen(null)}
            />
          )
        )}
      </aside>
    </div>
  );
}
