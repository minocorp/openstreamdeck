export type Swatch = { hex: string; en: string; ko: string };

// Every colour has the same contrast with white text (4.6:1), so no key reads louder than another.
export const PALETTE: Swatch[] = [
  { hex: "#C35047", en: "Red", ko: "빨강" },
  { hex: "#B95B09", en: "Orange", ko: "주황" },
  { hex: "#956F03", en: "Mustard", ko: "겨자" },
  { hex: "#178739", en: "Green", ko: "초록" },
  { hex: "#158283", en: "Teal", ko: "청록" },
  { hex: "#2E75CB", en: "Blue", ko: "파랑" },
  { hex: "#8861C4", en: "Purple", ko: "보라" },
  { hex: "#B95087", en: "Pink", ko: "분홍" },
];
