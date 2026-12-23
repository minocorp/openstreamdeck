import { COLOR } from "./colors";
import type { Profile } from "./deck";
import { $, t } from "./device";
import { FILLER } from "./filler";
import type { Grid } from "./protocol";

const { blue, purple, green, orange, teal, pink, mustard, red } = COLOR;
const PAINT = [blue, , , purple, , green, , , orange, , teal, , , pink, , mustard, , red, ,];

export const fillGrid = ({ columns, rows }: Grid): Profile => ({
  grid: { columns, rows },
  keys: FILLER.slice(0, columns * rows).map(([icon, en, ko], index) => ({
    title: document.documentElement.lang === "ko" ? ko : en,
    icon,
    color: PAINT[index % PAINT.length],
    effect: t.effect.cell(index + 1, columns * rows),
  })),
});

const side = (value: number) => Math.min(8, Math.max(2, value));

/** The 8 × 8 picker. It calls back with a deck of the size under the pointer. */
export function gridPicker(change: (profile: Profile) => void) {
  const picker = $("#picker");
  const cells = Array.from({ length: 64 }, () => document.createElement("i"));
  picker.append(...cells);
  let grid: Grid = { columns: 0, rows: 0 };
  const pick = (columns: number, rows: number) => {
    const next = { columns: side(columns), rows: side(rows) };
    if (next.columns === grid.columns && next.rows === grid.rows) return;
    grid = next;
    $("#size").textContent = `${grid.columns} × ${grid.rows}`;
    cells.forEach((cell, index) => cell.classList.toggle("on", index % 8 < grid.columns && index < grid.rows * 8));
    change(fillGrid(grid));
  };
  const point = (event: PointerEvent) => {
    const box = picker.getBoundingClientRect();
    pick(Math.ceil(((event.clientX - box.x) / box.width) * 8), Math.ceil(((event.clientY - box.y) / box.height) * 8));
  };
  picker.addEventListener("pointerdown", (event) => {
    picker.setPointerCapture(event.pointerId);
    point(event);
  });
  picker.addEventListener("pointermove", (event) => event.buttons && point(event));
  picker.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    pick(grid.columns + step[0]!, grid.rows + step[1]!);
  });
  pick(5, 3);
}
