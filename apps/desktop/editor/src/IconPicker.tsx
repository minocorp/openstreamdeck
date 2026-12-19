import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type { Button } from "./generated/Button";
import { t } from "./i18n";
import { searchIcons, suggestIcons } from "./iconHints";
import { Hint } from "./Inspector";
import { Input } from "./ui/input";

const RESULTS = 140;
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

export function IconPicker({ button, onPick }: { button: Button; onPick: (name: string) => void }) {
  const icons = useIcons();
  const [query, setQuery] = useState("");
  const value = button.icon?.type === "builtin" ? button.icon.name : undefined;
  const all = useMemo(() => (icons ? Object.keys(icons) : []), [icons]);
  const suggested = useMemo(() => (query.trim() ? [] : suggestIcons(button, all)), [button, all, query]);
  const found = useMemo(() => searchIcons(query, all).slice(0, RESULTS), [all, query]);
  const grid = (names: string[], label: string) => (
    <div className="grid grid-cols-7 gap-0.5" role="listbox" aria-label={label}>
      {names.map((name) => (
        <button
          key={name}
          type="button"
          role="option"
          aria-selected={name === value}
          title={name}
          aria-label={name}
          className="grid aspect-square place-items-center rounded-md text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 aria-selected:bg-primary aria-selected:text-primary-foreground"
          onClick={() => onPick(name)}
        >
          <svg className="size-5" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icons?.[name] ?? "" }} />
        </button>
      ))}
    </div>
  );
  return (
    <div className="grid gap-2">
      <Input type="search" autoFocus placeholder={t.searchIcons} aria-label={t.searchIcons} value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="grid max-h-72 gap-1.5 overflow-y-auto">
        {icons && suggested.length > 0 && (
          <>
            <h4 className="px-0.5 text-xs font-semibold text-faint">{t.suggested}</h4>
            {grid(suggested, t.suggested)}
            <h4 className="mt-1 px-0.5 text-xs font-semibold text-faint">{t.allIcons}</h4>
          </>
        )}
        {icons && grid(found, t.icon)}
        {icons && found.length === 0 && <Hint>{t.noIcons}</Hint>}
      </div>
    </div>
  );
}
