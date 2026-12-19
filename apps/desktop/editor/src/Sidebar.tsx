import type { Config } from "./generated/Config";
import { t } from "./i18n";

export function Sidebar(props: {
  config: Config;
  desktopName: string;
  current: string | null;
  onProfile: (id: string) => void;
  onAddProfile: () => void;
  onDevices: () => void;
}) {
  const { config, current } = props;
  return (
    <aside className="sidebar">
      <p className="desktop-name">{props.desktopName}</p>
      <h2>{t.profiles}</h2>
      <ul>
        {config.profiles.map((profile) => {
          const apps = profile.auto_switch?.apps.length ?? 0;
          const detail = profile.id === config.default_profile_id ? t.defaultProfile : apps > 0 ? t.appCount(apps) : null;
          return (
            <li key={profile.id}>
              <button
                type="button"
                className="item"
                aria-current={profile.id === current ? "page" : undefined}
                onClick={() => props.onProfile(profile.id)}
              >
                <span className="item-name">{profile.name || t.newProfile}</span>
                {detail && <span className="item-detail">{detail}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="link add" onClick={props.onAddProfile}>
        {t.addProfile}
      </button>
      <div className="sidebar-bottom">
        <button type="button" className="item" aria-current={current === null ? "page" : undefined} onClick={props.onDevices}>
          <span className="item-name">{t.devices}</span>
        </button>
      </div>
    </aside>
  );
}
