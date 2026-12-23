// When everything happens, in beats. The picture, the 3D phone and the sound all read this file.
export const BPM = 112, FPS = 60, BEATS = 84, FRAMES = 2700;
export const seconds = (beat) => (beat * 60) / BPM;
export const beatOf = (frame) => ((frame / FPS) * BPM) / 60;

export const C = { red: "#C35047", orange: "#B95B09", mustard: "#956F03", green: "#178739", teal: "#158283", blue: "#2E75CB", purple: "#8861C4", pink: "#B95087", brand: "#1E6EF4", ink: "#171719", black: "#000000" };

const clamp = (x) => Math.min(1, Math.max(0, x));
export const span = (b, from, length) => clamp((b - from) / length);
export const inOut = (x) => (x < 0.5 ? 16 * x ** 5 : 1 - (-2 * x + 2) ** 5 / 2);
export const out = (x) => 1 - (1 - x) ** 4;
/** The spring the app uses when a key comes back up: response 0.3 s, damping 0.55. */
export const spring = (s, response = 0.3, damping = 0.55) => {
  if (s <= 0) return 0;
  const w = (2 * Math.PI) / response, d = w * Math.sqrt(1 - damping ** 2);
  return 1 - Math.exp(-damping * w * s) * (Math.cos(d * s) + ((damping * w) / d) * Math.sin(d * s));
};

/** Undo runs the film itself backwards, from its press to the first screen. */
export const UNDO = { at: 24, from: 24.7, to: 27.7, back: 8 };
export const filmTime = (b) => {
  if (b < UNDO.from || b >= 28) return b;
  const back = UNDO.from + (UNDO.back - UNDO.from) * (1 - (1 - span(b, UNDO.from, UNDO.to - UNDO.from)) ** 1.6);
  return beatOf(Math.round(seconds(back) * FPS)); // on a frame the film has already shown
};

// Keys that go down: beat, deck, key. The first press of a scene also floods it with color.
export const PRESSES = [
  [1, "home", 7], [9, "home", 12], [10.5, "home", 12], [12, "home", 0], [16, "home", 5], [20, "home", 3], [22, "home", 2], [24, "home", 1], [28, "home", 8],
  [30, "music", 1], [31, "music", 5], [33, "code", 1], [34.5, "code", 2], [37, "call", 2], [38.5, "call", 0],
  [44, "code", 4], [52, "grid", 27], [57.5, "make", 3], [60, "mute", 0], [68, "mute", 0], [76, "get", 3],
];

// A phone lies on its back at the origin; lengths are centimetres.
const PHONE = { w: 15, h: 7.15, d: 0.82, r: 1.15, rim: 0.17 };
const TABLET = { w: 24.8, h: 18.7, d: 0.6, r: 1.5, rim: 0.62 };
const pose = (x, y, up, side, far, lens = 50, body = PHONE) => ({ x, y, up, side, far, lens, ...body });
export const POSE = {
  macro: pose(0.12, 0.12, 32, -26, 9, 100),
  inside: pose(0, 0.17, 88, 0, 4.7, 100),
  hero: pose(0, 2.6, 50, 0, 30),
  reply: pose(0, 3.4, 44, 0, 30),
  deploy: pose(4.6, 1, 46, 24, 30),
  shot: pose(-4.8, 1, 46, -24, 30),
  front: pose(5.4, 2.9, 42, 20, 29),
  grid: pose(-4.9, 0.2, 56, -16, 32),
  tablet: pose(-8.6, 0.6, 52, -20, 47, 50, TABLET),
  make: pose(3.7, 2.4, 46, 20, 31),
};
const MOVES = [
  [1.08, 0.72, "inside", (x) => x ** 3], [2, 3, "hero", inOut], [12, 1.6, "reply", inOut], [16, 1.9, "deploy", inOut], [20, 1.9, "shot", inOut],
  [28, 1.9, "front", inOut, "hero"], [44, 1.9, "grid", inOut], [48, 1.7, "tablet", inOut], [52, 1.9, "make", inOut],
];
const mix = (a, b, x) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + (b[k] - a[k]) * x]));
export function camera(b) {
  let now = POSE.macro;
  for (const [at, length, name, ease, from] of MOVES) {
    if (b < at) break;
    now = mix(from ? POSE[from] : now, POSE[name], ease(span(b, at, length)));
  }
  return now;
}

// Scenes, each with its ground. A scene spreads from the key that was pressed, over the one before.
export const FLOOD = 1.15;
export const SCENES = [
  { name: "play", at: 0, ground: C.black, phone: true },
  { name: "hero", at: 1.7, ground: C.brand, phone: true, cut: true },
  { name: "hero", at: 9, ground: C.ink, phone: true, dark: true },
  { name: "hero", at: 10.5, ground: C.brand, phone: true },
  { name: "reply", at: 12, ground: C.pink, phone: true },
  { name: "deploy", at: 16, ground: C.red, phone: true },
  { name: "shot", at: 20, ground: C.mustard, phone: true },
  { name: "front", at: 28, ground: C.purple, phone: true },
  { name: "grid", at: 44, ground: C.teal, phone: true },
  { name: "make", at: 52, ground: C.orange, phone: true },
  { name: "mute", at: 60, ground: C.black, cut: true },
  { name: "wall", at: 68, ground: C.black, cut: true },
  { name: "get", at: 72, ground: C.green },
  { name: "end", at: 76, ground: C.black },
];
/** The scenes on screen at a beat, back to front. */
export function onScreen(b) {
  let i = SCENES.length - 1;
  while (SCENES[i].at > b) i--;
  const flooding = !SCENES[i].cut && i > 0 && b < SCENES[i].at + FLOOD;
  // After Undo, the film stands at its first screen again.
  const before = SCENES[i].at === 28 ? SCENES[1] : SCENES[i - 1];
  return flooding ? [before, SCENES[i]] : [SCENES[i]];
}

/** The 3D picture a scene needs. Frames that need the same one share it. */
export function phoneShot(scene, b) {
  const p = camera(b), key = Object.values(p).map((v) => v.toFixed(3)).join("_") + scene.ground;
  let hash = 5381;
  for (const c of key) hash = ((hash * 33) ^ c.charCodeAt(0)) >>> 0;
  return { id: `${hash.toString(36)}`, ground: scene.ground, ...p };
}

/** When each step of making a key happens. */
export const MAKE = { name: 53, color: 54.6, open: 55.3, pick: 56.2, done: 56.7 };
export const FRONT = [[28, "music"], [32, "code"], [36, "call"], [40, "music"], [41, "code"], [42, "call"], [43, "code"]];
export const GRID = [[44, 2, 2], [45, 3, 2], [46, 4, 3], [47, 5, 3], [48, 6, 5], [49, 7, 6], [50, 8, 8]];
export const at = (list, b) => list.findLast(([from]) => from <= b) ?? list[0];
