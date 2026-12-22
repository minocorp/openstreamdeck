import { describe, expect, test } from "vitest";
import { MINIMUM_TEXT_RATIO, prefersDarkGlyph, ratio } from "@/lib/contrast";
import { PALETTE } from "@/lib/palette";

describe("contrast", () => {
  test("every palette swatch meets WCAG AA contrast with white glyphs", () => {
    expect(ratio("#FFFFFF", "#000000")).toBeCloseTo(21);
    for (const swatch of PALETTE) {
      expect(ratio(swatch.hex, "#FFFFFF")).toBeGreaterThanOrEqual(MINIMUM_TEXT_RATIO);
      expect(prefersDarkGlyph(swatch.hex)).toBe(false);
    }
    expect(prefersDarkGlyph("#FFCC00")).toBe(true);
    expect(prefersDarkGlyph(undefined)).toBe(false);
  });

  test("editor faint and warn tokens meet WCAG AA contrast on both light and dark surfaces", () => {
    // Light theme tokens on canvas (#ffffff) and shell (#f1f2f5)
    expect(ratio("#636974", "#FFFFFF")).toBeGreaterThanOrEqual(MINIMUM_TEXT_RATIO);
    expect(ratio("#636974", "#F1F2F5")).toBeGreaterThanOrEqual(MINIMUM_TEXT_RATIO);
    expect(ratio("#9E5A00", "#FFFFFF")).toBeGreaterThanOrEqual(MINIMUM_TEXT_RATIO);

    // Dark theme tokens on canvas (#141517) and shell (#0d0e10)
    expect(ratio("#8A92A1", "#141517")).toBeGreaterThanOrEqual(MINIMUM_TEXT_RATIO);
    expect(ratio("#8A92A1", "#0D0E10")).toBeGreaterThanOrEqual(MINIMUM_TEXT_RATIO);
    expect(ratio("#EAB308", "#141517")).toBeGreaterThanOrEqual(MINIMUM_TEXT_RATIO);
  });
});
