import { expect, test } from "vitest";
import { MINIMUM_TEXT_RATIO, prefersDarkGlyph, ratio } from "./contrast";
import { PALETTE } from "./palette";

test("matches the desktop contrast rule", () => {
  expect(ratio("#FFFFFF", "#000000")).toBeCloseTo(21);
  for (const swatch of PALETTE.filter((swatch) => swatch.hex !== "#FFCC00")) {
    expect(ratio(swatch.hex, "#FFFFFF")).toBeGreaterThanOrEqual(MINIMUM_TEXT_RATIO);
    expect(prefersDarkGlyph(swatch.hex)).toBe(false);
  }
  expect(prefersDarkGlyph("#FFCC00")).toBe(true);
  expect(prefersDarkGlyph(undefined)).toBe(false);
});
