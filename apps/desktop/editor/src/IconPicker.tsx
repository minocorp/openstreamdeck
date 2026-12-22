import { cn } from "cn";
import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type { Button } from "./generated/Button";
import { lang, t } from "./i18n";
import { categoryIcons, ICON_CATEGORIES, searchIcons, suggestIcons, type IconCategoryId } from "./iconHints";
import { Hint } from "./Inspector";
import { Input } from "./ui/input";

const RESULTS = 140;
let loading: Promise<Record<string, string>> | null = null;

export function useIcons(): Record<string, string> | null {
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

export function BuiltinGlyph({ name, className }: { name: string; className?: string }) {
  const icons = useIcons();
  const body = icons?.[name];
  if (!body) return null;
  return <svg className={cn("size-4 shrink-0", className)} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: body }} />;
}

export function IconPicker({ button, onPick }: { button: Button; onPick: (name: string) => void }) {
  const icons = useIcons();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<IconCategoryId>("essentials");

  const value = button.icon?.type === "builtin" ? button.icon.name : undefined;
  const all = useMemo(() => (icons ? Object.keys(icons) : []), [icons]);
  const searching = query.trim().length > 0;
  const suggested = useMemo(() => (searching ? [] : suggestIcons(button, all).slice(0, 7)), [button, all, searching]);
  const shown = useMemo(
    () => (searching ? searchIcons(query, all).slice(0, RESULTS) : categoryIcons(category, all)),
    [searching, query, all, category],
  );

  const grid = (names: string[], label: string) => (
    <div className="grid grid-cols-7 gap-1" role="listbox" aria-label={label}>
      {names.map((name) => (
        <button
          key={name}
          type="button"
          role="option"
          aria-selected={name === value}
          title={name}
          aria-label={name}
          className="grid aspect-square cursor-default place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45 aria-selected:bg-focus-soft aria-selected:text-focus aria-selected:ring-1 aria-selected:ring-focus/40"
          onClick={() => onPick(name)}
        >
          <svg className="size-5" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icons?.[name] ?? "" }} />
        </button>
      ))}
    </div>
  );

  return (
    <div className="grid gap-2.5">
      <Input
        type="search"
        autoFocus
        placeholder={t.searchIcons}
        aria-label={t.searchIcons}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      {!searching && (
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {ICON_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn(
                "h-6 shrink-0 cursor-default rounded-md px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus/45",
                category === item.id ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
              onClick={() => setCategory(item.id)}
            >
              {item[lang]}
            </button>
          ))}
        </div>
      )}

      <div className="grid max-h-64 gap-2 overflow-y-auto pr-0.5">
        {icons && suggested.length > 0 && (
          <div className="grid gap-1">
            <h4 className="px-0.5 text-xs font-semibold text-faint">{t.suggested}</h4>
            {grid(suggested, t.suggested)}
          </div>
        )}
        {icons && shown.length > 0 && (
          <div className="grid gap-1">
            {suggested.length > 0 && (
              <h4 className="px-0.5 text-xs font-semibold text-faint">
                {ICON_CATEGORIES.find((item) => item.id === category)?.[lang]}
              </h4>
            )}
            {grid(shown, t.icon)}
          </div>
        )}
        {icons && shown.length === 0 && <Hint>{t.noIcons}</Hint>}
      </div>
    </div>
  );
}
