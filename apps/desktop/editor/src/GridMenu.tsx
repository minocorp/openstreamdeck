import { GridFourIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { useState } from "react";
import type { Grid } from "./generated/Grid";
import { t } from "./i18n";
import { Hint, SelectField } from "./Inspector";
import { GRID_SIDES } from "./model";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

const PRESETS: { name: keyof typeof t.gridPresets; grid: Grid }[] = [
  { name: "small", grid: { columns: 3, rows: 2 } },
  { name: "standard", grid: { columns: 5, rows: 3 } },
  { name: "portrait", grid: { columns: 3, rows: 5 } },
  { name: "large", grid: { columns: 8, rows: 4 } },
];

const SIDES = GRID_SIDES.map((side) => ({ value: String(side), label: String(side) }));

function same(a: Grid, b: Grid): boolean {
  return a.columns === b.columns && a.rows === b.rows;
}

// The deck's grid, picked from a few shapes or by columns and rows. `onChange` answers how many keys had to move.
export function GridMenu({ grid, onChange }: { grid: Grid; onChange: (grid: Grid) => number }) {
  const [moved, setMoved] = useState(0);
  const apply = (next: Grid) => {
    if (!same(next, grid)) setMoved(onChange(next));
  };
  return (
    <Popover onOpenChange={(open) => open || setMoved(0)}>
      <PopoverTrigger
        aria-label={t.grid}
        className="inline-flex h-6 shrink-0 cursor-default items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted-foreground tabular-nums transition-colors duration-100 outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45 data-popup-open:bg-accent data-popup-open:text-foreground"
      >
        <GridFourIcon className="size-3.5" />
        {grid.columns} × {grid.rows}
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-72 gap-3 p-3">
        <h3 className="text-sm font-semibold">{t.grid}</h3>
        <div className="grid grid-cols-4 gap-1" role="group" aria-label={t.grid}>
          {PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              aria-pressed={same(preset.grid, grid)}
              className={cn(
                "grid cursor-default justify-items-center gap-1 rounded-md px-1 py-2 text-xs text-muted-foreground transition-colors duration-100 outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45",
                same(preset.grid, grid) && "bg-accent font-semibold text-foreground",
              )}
              onClick={() => apply(preset.grid)}
            >
              <Shape grid={preset.grid} />
              <span>{t.gridPresets[preset.name]}</span>
              <span className="text-faint tabular-nums">
                {preset.grid.columns} × {preset.grid.rows}
              </span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <SelectField label={t.columns} value={String(grid.columns)} options={SIDES} onChange={(value) => apply({ ...grid, columns: Number(value) })} />
          <span className="text-faint" aria-hidden="true">
            ×
          </span>
          <SelectField label={t.rows} value={String(grid.rows)} options={SIDES} onChange={(value) => apply({ ...grid, rows: Number(value) })} />
        </div>
        <Hint aria-live="polite">{moved > 0 ? t.movedKeys(moved) : t.gridHint}</Hint>
      </PopoverContent>
    </Popover>
  );
}

// A small drawing of the grid's cells.
function Shape({ grid }: { grid: Grid }) {
  const cell = 5;
  const gap = 1.5;
  const width = grid.columns * cell + (grid.columns - 1) * gap;
  const height = grid.rows * cell + (grid.rows - 1) * gap;
  return (
    <svg className="h-7 w-10" viewBox={`0 0 ${width} ${height}`} aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      {Array.from({ length: grid.columns * grid.rows }, (_, index) => (
        <rect
          key={index}
          x={(index % grid.columns) * (cell + gap)}
          y={Math.floor(index / grid.columns) * (cell + gap)}
          width={cell}
          height={cell}
          rx={1.1}
          className="fill-current opacity-60"
        />
      ))}
    </svg>
  );
}
