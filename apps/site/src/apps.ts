import { BRAND, COLOR } from "./colors";
import { icon } from "./deck";
import { $, t, wait } from "./device";
import { sound, TRACKS } from "./sound";

// The three apps in the "app in front" scene. Each one is small, but it really does what its keys say.

/* Music: the pads are the beat that plays, and a click changes it. */
const pads = $("#pads");
const steps: HTMLButtonElement[][] = t.front.rows.map((name, row) =>
  Array.from({ length: 16 }, (_, step) => {
    const pad = Object.assign(document.createElement("button"), { type: "button", tabIndex: row + step === 0 ? 0 : -1, ariaLabel: t.front.pad(name, step + 1) });
    pad.addEventListener("click", () => {
      const beat = TRACKS[sound.track]!.rows[row]!;
      beat[step] = !beat[step];
      drawPads();
    });
    return pad;
  }),
);
pads.append(...steps.flat());
function drawPads() {
  TRACKS[sound.track]!.rows.forEach((beat, row) => beat.forEach((on, step) => (steps[row]![step]!.ariaPressed = String(on))));
}
pads.addEventListener("keydown", (event) => {
  const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16 }[event.key];
  const all = steps.flat();
  const next = move && all[all.indexOf(event.target as HTMLButtonElement) + move];
  if (!next) return;
  event.preventDefault();
  for (const pad of all) pad.tabIndex = pad === next ? 0 : -1;
  next.focus();
});
function drawMusic() {
  $("#song").textContent = TRACKS[sound.track]!.name;
  $("#song-state").textContent = !sound.playing ? t.front.paused : sound.muted ? t.front.muted : t.front.playing(Math.round(sound.volume * 100));
  if (!sound.playing) for (const pad of steps.flat()) pad.classList.remove("now");
  drawPads();
}
sound.addEventListener("change", drawMusic);
sound.addEventListener("step", (event) => {
  const now = (event as CustomEvent<number>).detail;
  for (const row of steps) {
    row[(now + 15) % 16]!.classList.remove("now");
    row[now]!.classList.add("now");
  }
});
drawMusic();

/* Code editor */
type Line = { text: string; mark?: "new" | "off" };
const code: Line[] = [
  { text: 'import { deck } from "./deck";' },
  { text: "" },
  { text: 'deck.on("press", (key) => {' },
  { text: "  const action = key.action;" },
  { text: "  console.log(action);" },
  { text: "  return run(action);" },
  { text: "});" },
];
const codeState = $("#code-state");
function drawCode() {
  $("#code").replaceChildren(...code.map(({ text, mark }) => Object.assign(document.createElement("span"), { textContent: text || " ", className: mark ?? "" })));
}
drawCode();
let job = 0;
/** Shows a result, unless another key was pressed while it was on its way. */
async function after(ms: number, show: () => void) {
  const mine = ++job;
  await wait(ms);
  if (mine === job) show();
}
export const editor = {
  comment() {
    const line = code[4]!;
    const off = line.mark === "off";
    line.text = off ? "  console.log(action);" : "  // console.log(action);";
    line.mark = off ? undefined : "off";
    drawCode();
    codeState.textContent = t.front.changed;
  },
  snippet() {
    code.splice(7);
    code.push(...["", 'test("a press runs its action", () => {', "  expect(press(key)).toBe(true);", "});"].map((text): Line => ({ text, mark: "new" })));
    drawCode();
    codeState.textContent = t.front.changed;
  },
  async test() {
    codeState.textContent = t.front.testing;
    await after(900, () => (codeState.textContent = t.front.passed));
  },
  async commit() {
    await after(400, () => {
      for (const line of code) if (line.mark === "new") line.mark = undefined;
      drawCode();
      codeState.textContent = t.front.committed;
    });
  },
};

/* Video call */
const state = { mic: true, camera: true, hand: false, share: false, here: true };
const PEOPLE = [
  ["Ada", COLOR.teal],
  ["Lin", COLOR.orange],
  ["Sam", COLOR.pink],
];
function drawCall() {
  const { mic, camera, hand, share, here } = state;
  const tile = (color: string, big: string, name: string, more = "") => `<div class="tile" style="background:${color}">${big}<small>${name}</small>${more}</div>`;
  const others = PEOPLE.map(([name, color]) => tile(color!, name![0]!, name!)).join("");
  const you = tile(camera ? BRAND : "#3a3a3d", share ? icon("monitor-arrow-up") : camera ? t.front.you : icon("user"), share ? t.front.screen : mic ? t.front.you : t.front.mutedName, hand ? `<b>${icon("hand-palm")}</b>` : "");
  $("#call").innerHTML = others + (here ? you : "");
  $("#call-state").textContent = !here ? t.front.left : mic ? t.front.micOn : t.front.micOff;
}
drawCall();
export const toggleCall = (part: keyof typeof state) => () => {
  state[part] = !state[part];
  drawCall();
};
export const say = () => void ($("#call-state").textContent = t.front.message);
