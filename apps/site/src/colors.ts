// The editor's swatches. Each one has 4.6:1 contrast with white text, so any of them can be the page.
export const COLOR = {
  red: "#C35047",
  orange: "#B95B09",
  mustard: "#956F03",
  green: "#178739",
  teal: "#158283",
  blue: "#2E75CB",
  purple: "#8861C4",
  pink: "#B95087",
} as const;
export type ColorName = keyof typeof COLOR;

/** The blue key in the app icon. */
export const BRAND = "#1E6EF4";
export const INK = "#171719";
