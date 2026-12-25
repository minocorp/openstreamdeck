import { zlibSync } from "fflate";
import { countWireKeys, safeHexColor, type WireDeck, type WireKey } from "../src/share.ts";

const WIDTH = 1200;
const HEIGHT = 630;

// Compact 5x7 uppercase/ASCII bitmap glyphs so dynamic 1200x630 PNG cards render in ~3ms with zero WASM/font deps.
const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "·": ["00000", "00000", "00000", "00100", "00000", "00000", "00000"],
  "×": ["00000", "10001", "01010", "00100", "01010", "10001", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

type Rgb = [number, number, number];

function parseRgb(hex: string): Rgb {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function blend(dst: Uint8Array, offset: number, [r, g, b]: Rgb, alpha: number) {
  if (alpha <= 0) return;
  if (alpha >= 1) {
    dst[offset] = r;
    dst[offset + 1] = g;
    dst[offset + 2] = b;
    return;
  }
  const inv = 1 - alpha;
  dst[offset] = Math.round(dst[offset]! * inv + r * alpha);
  dst[offset + 1] = Math.round(dst[offset + 1]! * inv + g * alpha);
  dst[offset + 2] = Math.round(dst[offset + 2]! * inv + b * alpha);
}

function fillRoundedRect(buf: Uint8Array, x: number, y: number, w: number, h: number, radius: number, color: Rgb, alpha = 1) {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(WIDTH, Math.ceil(x + w));
  const y1 = Math.min(HEIGHT, Math.ceil(y + h));
  const r = Math.min(radius, w / 2, h / 2);
  const r2 = r * r;
  for (let py = y0; py < y1; py++) {
    const dy = py < y + r ? y + r - py : py >= y + h - r ? py - (y + h - r) + 1 : 0;
    for (let px = x0; px < x1; px++) {
      const dx = px < x + r ? x + r - px : px >= x + w - r ? px - (x + w - r) + 1 : 0;
      if (dx > 0 && dy > 0) {
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
      }
      blend(buf, (py * WIDTH + px) * 3, color, alpha);
    }
  }
}

function drawText(buf: Uint8Array, text: string, x: number, y: number, scale: number, color: Rgb, maxWidth: number) {
  const upper = text.toUpperCase();
  const step = 6 * scale;
  let cx = Math.round(x);
  for (const ch of upper) {
    if (cx + 5 * scale > x + maxWidth) break;
    const glyph = FONT[ch];
    if (glyph) {
      for (let row = 0; row < 7; row++) {
        const line = glyph[row]!;
        for (let col = 0; col < 5; col++) {
          if (line[col] !== "1") continue;
          fillRoundedRect(buf, cx + col * scale, y + row * scale, scale, scale, 0, color, 1);
        }
      }
    }
    cx += step;
  }
}

function drawBrandMark(buf: Uint8Array, x: number, y: number, size: number) {
  fillRoundedRect(buf, x, y, size, size, size * 0.22, [30, 110, 244], 1);
  const pad = size * 0.2;
  const gap = size * 0.08;
  const cell = (size - pad * 2 - gap * 2) / 3;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      fillRoundedRect(buf, x + pad + c * (cell + gap), y + pad + r * (cell + gap), cell, cell, cell * 0.25, [255, 255, 255], 1);
    }
  }
}

export function renderDeckOgPng(deck: WireDeck): Uint8Array {
  // 24-bit RGB image buffer (1200 x 630 x 3).
  const rgb = new Uint8Array(WIDTH * HEIGHT * 3);
  // Deep OLED slate background with subtle diagonal brand blue glow.
  for (let y = 0; y < HEIGHT; y++) {
    const ty = y / HEIGHT;
    for (let x = 0; x < WIDTH; x++) {
      const tx = x / WIDTH;
      const glow = Math.max(0, 1 - Math.hypot((tx - 0.14) * 1.4, (ty - 0.22) * 1.6)) * 0.24;
      const off = (y * WIDTH + x) * 3;
      rgb[off] = Math.round(14 + 30 * glow);
      rgb[off + 1] = Math.round(15 + 110 * glow);
      rgb[off + 2] = Math.round(18 + 244 * glow);
    }
  }

  // Left brand & metadata column.
  drawBrandMark(rgb, 64, 72, 48);
  drawText(rgb, "OPENSTREAMDECK", 128, 86, 3, [235, 238, 245], 380);

  const title = deck.n.replace(/[^A-Za-z0-9 .&/+-]/g, "").trim() || "SHARED DECK";
  const titleWords = title.split(/\s+/);
  let line1 = "";
  let line2 = "";
  for (const word of titleWords) {
    if ((line1 + " " + word).trim().length <= 12) line1 = (line1 + " " + word).trim();
    else if ((line2 + " " + word).trim().length <= 12) line2 = (line2 + " " + word).trim();
  }
  drawText(rgb, line1 || title.slice(0, 12), 64, 210, 6, [255, 255, 255], 450);
  if (line2) drawText(rgb, line2, 64, 270, 6, [255, 255, 255], 450);

  const [cols, rows] = deck.g;
  const totalKeys = countWireKeys(deck);
  const metaY = line2 ? 350 : 295;
  drawText(rgb, `${cols}×${rows} · ${totalKeys} KEYS`, 64, metaY, 3, [156, 166, 182], 420);
  drawText(rgb, "OPENSTREAMDECK.COM", 64, 536, 2, [110, 120, 138], 420);

  // Right hardware phone/deck slab.
  const slabX = 540;
  const slabY = 74;
  const slabW = 596;
  const slabH = 482;
  fillRoundedRect(rgb, slabX - 3, slabY - 3, slabW + 6, slabH + 6, 42, [255, 255, 255], 0.14);
  fillRoundedRect(rgb, slabX, slabY, slabW, slabH, 40, [8, 8, 10], 1);

  const pad = 28;
  const gap = Math.max(8, 16 - Math.max(cols, rows));
  const innerW = slabW - pad * 2;
  const innerH = slabH - pad * 2;
  const cell = Math.floor(Math.min((innerW - gap * (cols - 1)) / cols, (innerH - gap * (rows - 1)) / rows));
  const gridW = cell * cols + gap * (cols - 1);
  const gridH = cell * rows + gap * (rows - 1);
  const startX = slabX + Math.floor((slabW - gridW) / 2);
  const startY = slabY + Math.floor((slabH - gridH) / 2);

  const bySlot = new Map<number, WireKey>();
  for (const key of deck.pages[0] ?? []) bySlot.set(key.s, key);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const slot = r * cols + c;
      const kx = startX + c * (cell + gap);
      const ky = startY + r * (cell + gap);
      const radius = Math.max(8, Math.round(cell * 0.2));
      const key = bySlot.get(slot);
      if (!key) {
        fillRoundedRect(rgb, kx, ky, cell, cell, radius, [255, 255, 255], 0.05);
        continue;
      }
      const hex = safeHexColor(key.c) ?? "#1F1F1F";
      const bg = parseRgb(hex);
      fillRoundedRect(rgb, kx, ky, cell, cell, radius, bg, 1);
      // Subtle top inner specular highlight matching hardware keycap, inset from rounded corners.
      const inset = Math.max(6, Math.round(radius * 0.7));
      fillRoundedRect(rgb, kx + inset, ky + 3, Math.max(4, cell - inset * 2), Math.max(2, Math.round(cell * 0.04)), 2, [255, 255, 255], 0.16);

      if (key.f) {
        const dot = Math.max(6, Math.round(cell * 0.18));
        const dgap = Math.max(3, Math.round(cell * 0.07));
        const bx = kx + Math.floor((cell - dot * 2 - dgap) / 2);
        const by = ky + Math.floor((cell - dot * 2 - dgap) / 2) - Math.round(cell * 0.06);
        const children = key.f[0]?.slice(0, 4) ?? [];
        for (let i = 0; i < 4; i++) {
          const ch = safeHexColor(children[i]?.c);
          fillRoundedRect(rgb, bx + (i % 2) * (dot + dgap), by + Math.floor(i / 2) * (dot + dgap), dot, dot, 3, ch ? parseRgb(ch) : [255, 255, 255], ch ? 1 : 0.22);
        }
      } else {
        // Center glyph badge dot/square representing key icon.
        const iconBox = Math.max(10, Math.round(cell * 0.28));
        fillRoundedRect(
          rgb,
          kx + Math.floor((cell - iconBox) / 2),
          ky + Math.floor(cell * 0.24),
          iconBox,
          iconBox,
          Math.max(4, Math.round(iconBox * 0.3)),
          [255, 255, 255],
          0.88,
        );
      }

      if (cell >= 64 && key.t) {
        const scale = cell >= 130 ? 2 : 1;
        const maxChars = Math.max(4, Math.floor((cell - 12) / (6 * scale)));
        const rawLabel = key.t.replace(/[^A-Za-z0-9 +.-]/g, "").trim();
        const label = rawLabel.length <= maxChars ? rawLabel : rawLabel.slice(0, maxChars).trimEnd();
        if (label) {
          const tw = label.length * 6 * scale - scale;
          drawText(rgb, label, kx + Math.max(4, Math.floor((cell - tw) / 2)), ky + cell - 7 * scale - Math.round(cell * 0.14), scale, [255, 255, 255], cell - 8);
        }
      }
    }
  }

  return encodePngRgb(WIDTH, HEIGHT, rgb);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, payload: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + payload.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payload.length, false);
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(payload, 8);
  view.setUint32(8 + payload.length, crc32(chunk.subarray(4, 8 + payload.length)), false);
  return chunk;
}

function encodePngRgb(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const stride = width * 3;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter: None
    raw.set(rgb.subarray(y * stride, (y + 1) * stride), rowOff + 1);
  }
  const compressed = zlibSync(raw, { level: 1 });
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: Truecolor RGB

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = pngChunk("IHDR", ihdr);
  const cIdat = pngChunk("IDAT", compressed);
  const cIend = pngChunk("IEND", new Uint8Array(0));
  const out = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  out.set(sig, 0);
  out.set(cIhdr, sig.length);
  out.set(cIdat, sig.length + cIhdr.length);
  out.set(cIend, sig.length + cIhdr.length + cIdat.length);
  return out;
}
