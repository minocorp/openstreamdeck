import type { Grid } from "./protocol";

/** A wide deck on an upright phone is laid out tall, in the same reading order, so its keys stay large. */
export function upright({ columns, rows }: Grid, width: number, height: number) {
  const turned = width < height ? columns > rows : rows > columns;
  const order = Array.from({ length: columns * rows }, (_, index) => index);
  return turned ? { columns: rows, rows: columns, order } : { columns, rows, order };
}
