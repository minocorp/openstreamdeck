import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { t } from "./i18n";

const RESULTS = 96;
let loading: Promise<Record<string, string>> | null = null;

function useIcons(): Record<string, string> | null {
  const [icons, setIcons] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    loading ??= api.icons();
    let live = true;
    loading.then(
      (loaded) => live && setIcons(loaded),
      () => {
        loading = null;
      },
    );
    return () => {
      live = false;
    };
  }, []);
  return icons;
}

export function IconPicker({ value, onPick }: { value: string | undefined; onPick: (name: string) => void }) {
  const icons = useIcons();
  const [query, setQuery] = useState("");
  const names = useMemo(() => {
    if (!icons) return [];
    const needle = query.trim().toLowerCase().replaceAll(" ", "-");
    const matches = Object.keys(icons).filter((name) => name.includes(needle));
    matches.sort((a, b) => Number(!a.startsWith(needle)) - Number(!b.startsWith(needle)) || a.localeCompare(b));
    const shown = matches.slice(0, RESULTS);
    return value && !shown.includes(value) && !needle ? [value, ...shown.slice(0, -1)] : shown;
  }, [icons, query, value]);
  return (
    <div className="icon-picker">
      <input type="search" placeholder={t.searchIcons} aria-label={t.searchIcons} value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="icon-grid" role="listbox" aria-label={t.icon}>
        {icons &&
          names.map((name) => (
            <button
              key={name}
              type="button"
              role="option"
              aria-selected={name === value}
              title={name}
              aria-label={name}
              onClick={() => onPick(name)}
            >
              <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icons[name] ?? "" }} />
            </button>
          ))}
      </div>
      {icons && names.length === 0 && <p className="hint">{t.noIcons}</p>}
    </div>
  );
}
