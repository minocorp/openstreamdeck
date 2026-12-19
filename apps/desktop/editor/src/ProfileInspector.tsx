import { useEffect, useState } from "react";
import { api } from "./api";
import type { Change } from "./document";
import type { Profile } from "./generated/Profile";
import type { RunningApp } from "./generated/RunningApp";
import { t } from "./i18n";
import { Section } from "./KeyInspector";
import { removeProfile, updateProfile } from "./model";

export function ProfileInspector(props: { profile: Profile; isDefault: boolean; canDelete: boolean; change: Change; onDeleted: () => void }) {
  const { profile, change } = props;
  const [running, setRunning] = useState<RunningApp[]>([]);
  useEffect(() => {
    api.apps().then(setRunning, () => setRunning([]));
  }, []);
  const apps = profile.auto_switch?.apps ?? [];
  const nameOf = (bundleId: string) => running.find((app) => app.bundle_id === bundleId)?.name ?? bundleId;
  const setApps = (next: string[]) =>
    change((config) => updateProfile(config, profile.id, (current) => ({ ...current, auto_switch: next.length ? { apps: next } : undefined })));

  return (
    <div className="inspector-body">
      <Section title={t.profileName}>
        <input
          aria-label={t.profileName}
          value={profile.name}
          onChange={(event) => change((config) => updateProfile(config, profile.id, (current) => ({ ...current, name: event.target.value })), `profile:${profile.id}`)}
        />
      </Section>

      <Section title={t.autoSwitch}>
        <p className="hint">{t.autoSwitchHelp}</p>
        {apps.length > 0 && (
          <ul className="chips">
            {apps.map((bundleId) => (
              <li key={bundleId}>
                <span title={bundleId}>{nameOf(bundleId)}</span>
                <button type="button" aria-label={t.removeApp(nameOf(bundleId))} onClick={() => setApps(apps.filter((app) => app !== bundleId))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <select
          aria-label={t.addApp}
          value=""
          onChange={(event) => event.target.value && setApps([...apps, event.target.value])}
        >
          <option value="">{t.addApp}</option>
          {running
            .filter((app) => !apps.includes(app.bundle_id))
            .map((app) => (
              <option key={app.bundle_id} value={app.bundle_id}>
                {app.name}
              </option>
            ))}
        </select>
      </Section>

      <Section title={t.defaultProfile}>
        {props.isDefault ? (
          <p className="hint">{t.isDefault}</p>
        ) : (
          <button type="button" onClick={() => change((config) => ({ ...config, default_profile_id: profile.id }))}>
            {t.makeDefault}
          </button>
        )}
      </Section>

      <div className="footer">
        <button
          type="button"
          className="destructive"
          disabled={!props.canDelete}
          onClick={() => {
            if (!window.confirm(t.confirmDeleteProfile(profile.name))) return;
            change((config) => removeProfile(config, profile.id));
            props.onDeleted();
          }}
        >
          {t.deleteProfile}
        </button>
      </div>
    </div>
  );
}
