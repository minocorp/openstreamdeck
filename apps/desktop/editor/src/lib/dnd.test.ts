import { describe, expect, test } from "vitest";
import { ahead } from "@/lib/dnd";

// A 3x2 deck with a page strip centred under it.
const cells = [0, 1].flatMap((row) => [0, 1, 2].map((column) => ({ x: column * 100, y: row * 100 })));
const page = { x: 100, y: 190 };
const targets = [...cells, page];

describe("keyboard dragging", () => {
  test("an arrow goes to the next target that way, straight ahead first", () => {
    expect(ahead({ x: 0, y: 0 }, targets, "ArrowRight")).toEqual({ x: 100, y: 0 });
    expect(ahead({ x: 100, y: 0 }, targets, "ArrowDown")).toEqual({ x: 100, y: 100 });
    expect(ahead({ x: 100, y: 100 }, targets, "ArrowDown")).toEqual(page);
    expect(ahead({ x: 200, y: 100 }, targets, "ArrowUp")).toEqual({ x: 200, y: 0 });
  });

  test("stays put at the edge", () => {
    expect(ahead({ x: 0, y: 0 }, cells, "ArrowLeft")).toBeUndefined();
    expect(ahead({ x: 0, y: 0 }, cells, "ArrowUp")).toBeUndefined();
  });
});
