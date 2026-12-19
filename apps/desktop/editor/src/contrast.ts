export const MINIMUM_TEXT_RATIO = 4.5;

function luminance(hex: string): number {
  const rgb = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => {
    const value = ((rgb >> shift) & 0xff) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

export function ratio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

export function prefersDarkGlyph(background: string | undefined): boolean {
  if (!background) return false;
  const white = ratio(background, "#FFFFFF");
  return white < MINIMUM_TEXT_RATIO && ratio(background, "#000000") > white;
}
