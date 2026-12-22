import { cn } from "cn";
import { useEffect, useMemo, useState } from "react";
import { Hint } from "@/features/inspector/Inspector";
import { categoryIcons, ICON_CATEGORIES, searchIcons, suggestIcons, type IconCategoryId } from "@/features/pickers/iconHints";
import type { Button } from "@/generated/Button";
import { api } from "@/lib/api";
import { lang, t } from "@/lib/i18n";
import { Button as UIButton } from "@/ui/button";
import { Input } from "@/ui/input";

const RESULTS = 140;
let loading: Promise<Record<string, string>> | null = null;

function useIcons(): { icons: Record<string, string> | null; failed: boolean; retry: () => void } {
  const [icons, setIcons] = useState<Record<string, string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setFailed(false);
    loading ??= api.icons();
    let live = true;
    loading.then(
      (loaded) => live && setIcons(loaded),
      () => {
        loading = null;
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  return { icons, failed, retry: () => setAttempt((n) => n + 1) };
}

export function BuiltinGlyph({ name, className }: { name: string; className?: string }) {
  const { icons } = useIcons();
  const body = icons?.[name];
  if (!body) return null;
  return <svg className={cn("size-4 shrink-0", className)} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: body }} />;
}

type PickerTab = IconCategoryId | "all";

export function IconPicker({ button, onPick }: { button: Button; onPick: (name: string) => void }) {
  const { icons, failed, retry } = useIcons();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<PickerTab>("essentials");

  const value = button.icon?.type === "builtin" ? button.icon.name : undefined;
  const all = useMemo(() => (icons ? Object.keys(icons) : []), [icons]);
  const searching = query.trim().length > 0;
  const suggested = useMemo(() => (searching ? [] : suggestIcons(button, all).slice(0, 7)), [button, all, searching]);
  const suggestedSet = useMemo(() => new Set(suggested), [suggested]);

  const matched = useMemo(() => {
    if (searching) return searchIcons(query, all);
    if (category === "all") return all.filter((name) => !suggestedSet.has(name));
    return categoryIcons(category, all).filter((name) => !suggestedSet.has(name));
  }, [searching, query, all, category, suggestedSet]);

  const shown = useMemo(() => matched.slice(0, RESULTS), [matched]);

  const grid = (names: string[], label: string) => (
    <div className="grid grid-cols-7 gap-1" role="group" aria-label={label}>
      {names.map((name) => {
        const selected = name === value;
        return (
          <button
            key={name}
            type="button"
            aria-pressed={selected}
            title={name}
            aria-label={name}
            className={cn(
              "grid aspect-square cursor-default place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45",
              selected && "bg-focus-soft text-focus ring-1 ring-focus/40",
            )}
            onClick={() => onPick(name)}
          >
            <svg className="size-5" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icons?.[name] ?? "" }} />
          </button>
        );
      })}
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
          <button
            type="button"
            className={cn(
              "h-6 shrink-0 cursor-default rounded-md px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus/45",
              category === "all" ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
            onClick={() => setCategory("all")}
          >
            {t.allIcons}
          </button>
        </div>
      )}

      <div className="grid max-h-64 gap-2 overflow-y-auto pr-0.5">
        {!icons && !failed && <Hint className="py-4 text-center text-xs">{t.loadingIcons}</Hint>}
        {failed && (
          <div className="flex flex-col items-center gap-2 py-4">
            <Hint className="text-xs">{t.offline}</Hint>
            <UIButton size="sm" onClick={retry}>
              {t.retry}
            </UIButton>
          </div>
        )}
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
                {category === "all" ? t.allIcons : ICON_CATEGORIES.find((item) => item.id === category)?.[lang]}
              </h4>
            )}
            {grid(shown, t.icon)}
            {matched.length > shown.length && (
              <Hint className="pt-1 text-center text-xs tabular-nums">{t.moreResults(shown.length, matched.length)}</Hint>
            )}
          </div>
        )}
        {icons && shown.length === 0 && <Hint>{t.noIcons}</Hint>}
      </div>
    </div>
  );
}
