import { DotsThreeIcon, FolderPlusIcon, PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { lang, t } from "./i18n";
import { Inspector, InspectorBody, InspectorHeader, Section } from "./Inspector";
import { PALETTE } from "./palette";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Swatch, SwatchGroup } from "./ui/swatch";

export function BulkInspector(props: {
  count: number;
  canGroup: boolean;
  onColor: (color: string | undefined) => void;
  onGroup: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <Inspector>
      <InspectorHeader>
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold tabular-nums">{t.selectedCount(props.count)}</h2>
        <Button variant="ghost" size="sm" onClick={props.onClear}>
          {t.clear}
        </Button>
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.moreActions} title={t.moreActions} />}>
            <DotsThreeIcon weight="bold" className="size-4" />
          </PopoverTrigger>
          <PopoverContent side="bottom" align="end" className="w-44 p-1">
            <button
              type="button"
              className="flex h-7 w-full cursor-default items-center rounded-sm px-2 text-left text-sm text-destructive hover:bg-destructive-soft"
              onClick={() => {
                setMoreOpen(false);
                props.onDelete();
              }}
            >
              {t.deleteSelected(props.count)}
            </button>
          </PopoverContent>
        </Popover>
      </InspectorHeader>

      <InspectorBody>
        <Section title={t.background}>
          <SwatchGroup aria-label={t.background} value="__mixed__" onValueChange={(value) => props.onColor((value as string) || undefined)}>
            <Swatch value="" color="var(--key)" aria-label={t.none} title={t.none} />
            {PALETTE.map((swatch) => (
              <Swatch key={swatch.hex} value={swatch.hex} color={swatch.hex} aria-label={swatch[lang]} title={swatch[lang]} />
            ))}
            <label
              title={t.customColor}
              className="relative grid size-5 shrink-0 cursor-default place-items-center rounded-full border border-dashed border-input-hover text-faint has-focus-visible:ring-2 has-focus-visible:ring-focus"
            >
              <PlusIcon className="size-3" />
              <input
                type="color"
                className="absolute inset-0 cursor-default opacity-0"
                aria-label={t.customColor}
                defaultValue="#1F1F1F"
                onChange={(event) => props.onColor(event.target.value.toUpperCase())}
              />
            </label>
          </SwatchGroup>
        </Section>

        {props.canGroup && (
          <Section title={t.actions.folder} separated>
            <Button className="w-full" onClick={props.onGroup}>
              <FolderPlusIcon />
              {t.groupIntoFolder}
            </Button>
          </Section>
        )}
      </InspectorBody>
    </Inspector>
  );
}
