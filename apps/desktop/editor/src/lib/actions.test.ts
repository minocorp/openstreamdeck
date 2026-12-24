import { describe, expect, test } from "vitest";
import { moveItem, waitMilliseconds } from "@/lib/actions";

describe("steps", () => {
  test("takes a wait in seconds, up to a minute", () => {
    expect(waitMilliseconds("0.5")).toBe(500);
    expect(waitMilliseconds("60")).toBe(60000);
    for (const invalid of ["", " ", "-1", "61", "1s"]) expect(waitMilliseconds(invalid)).toBeNull();
  });

  test("moves a step without losing any", () => {
    expect(moveItem([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
  });
});
