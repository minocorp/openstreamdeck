import { BRAND, INK } from "./colors";
import { $, calm, docked, t, wait } from "./device";
import { sound } from "./sound";

// What keys do to this page. The deck itself only knows how to press keys.

/* Undo */
/** An undo says `false` when there was nothing left of it, and the one before it runs instead. */
const undos: (() => unknown)[] = [];
export function remember(undo: () => unknown) {
  undos.push(undo);
  if (undos.length > 40) undos.shift();
}
export function undo() {
  while (undos.length && undos.pop()!() === false);
}

/* The page's colour */
const ground = $("#ground");
export let colour: string = INK;
/** Sets the colour with no show, for a visitor who arrives in the middle of the page. */
export function fill(next: string) {
  paint(next);
  ground.style.background = next;
}
function paint(next: string) {
  colour = next;
  $('meta[name="theme-color"]').setAttribute("content", next);
}
export function flood(next: string, at?: { x: number; y: number }) {
  if (next === colour) return;
  paint(next);
  const layer = document.createElement("div");
  layer.style.background = next;
  ground.append(layer);
  const { x, y } = at ?? { x: innerWidth / 2, y: innerHeight / 2 };
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const spread = calm.matches ? { opacity: [0, 1] } : { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] };
  layer.animate(spread, { duration: calm.matches ? 200 : 700, easing: "cubic-bezier(.3,.7,.2,1)" }).finished.then(
    () => {
      if (layer.isConnected) while (ground.firstChild !== layer) ground.firstChild?.remove();
    },
    () => {},
  );
}
export function lights() {
  const before = colour;
  remember(() => flood(before));
  flood(colour === "#000000" ? BRAND : "#000000");
}

/* The headline */
const title = $("h1");
const lines = [...title.querySelectorAll<HTMLElement>(".line")];
// Every letter moves by itself, and a word never breaks across lines.
const setLine = (line: HTMLElement, text: string) =>
  line.replaceChildren(
    ...text.split(/( )/).map((part) => {
      if (part === " ") return part;
      const word = Object.assign(document.createElement("span"), { className: "word" });
      word.append(...[...part].map((letter) => Object.assign(document.createElement("i"), { textContent: letter })));
      return word;
    }),
  );
const setTitle = (text: string[]) => {
  if (text.length) title.ariaLabel = text.join(" ");
  lines.forEach((line, index) => setLine(line, text[index] ?? ""));
};
let words: string[] = t.hero.title;
let reply = 0;
let typing = 0;
setTitle(words);

export async function typeReply() {
  const before = words;
  const run = ++typing;
  words = t.replies[reply++ % t.replies.length]!;
  remember(() => {
    typing++;
    title.classList.remove("typing");
    setTitle((words = before));
  });
  title.classList.add("typing");
  setTitle([]);
  for (const [index, text] of words.entries()) {
    for (let end = 1; end <= text.length; end++) {
      if (run !== typing) return;
      setLine(lines[index]!, text.slice(0, end));
      title.dataset.line = String(index);
      await wait(24);
    }
  }
  title.ariaLabel = words.join(" ");
  await wait(500);
  if (run === typing) title.classList.remove("typing");
}

let zoom = 1;
const setZoom = (next: number) => title.style.setProperty("--zoom", String((zoom = Math.min(docked.matches ? 1 : 1.12, Math.max(0.64, next)))));
export function zoomBy(by: number) {
  const before = zoom;
  remember(() => setZoom(before));
  setZoom(zoom + by);
}

// While music plays the headline keeps time: a wave of width runs through its letters.
sound.addEventListener("step", (event) => {
  const step = (event as CustomEvent<number>).detail;
  if (step % 4 || calm.matches || scrollY > innerHeight || document.hidden) return;
  const strong = step % 8 === 0;
  for (const line of lines) {
    line.querySelectorAll("i").forEach((letter, index) => {
      const hangul = /[가-힣]/.test(letter.textContent ?? "");
      const rest = hangul ? { transform: "none" } : { fontStretch: "112%" };
      const peak = hangul ? { transform: strong ? "scale(1.14, .86)" : "scale(.84, 1.1)" } : { fontStretch: strong ? "145%" : "70%" };
      letter.animate([rest, { ...peak, offset: 0.3 }, rest], { duration: 420, delay: index * 14, easing: "ease-out" });
    });
  }
});

/* Windows that keys open */
const floating = $("#floating");
let opened = 0;
// Where windows open, as shares of the screen, so that they stay clear of the words and the deck in each scene.
const SPOTS: Record<string, [left: number, top: number][]> = {
  hero: [[1.4, 46], [79, 46]],
  make: [[55, 68], [77, 68]],
  private: [[70, 13]],
  pair: [[5, 60], [27, 60]],
};
const DOCKED: [number, number][] = [[5, 34], [24, 38]];
export function openWindow(name: string, text = "", kind = "") {
  const element = document.createElement("div");
  element.className = `window float ${kind}`;
  element.innerHTML = `<div class="bar"><i></i><i></i><i></i><span></span></div><div class="body"></div>`;
  element.querySelector("span")!.textContent = name;
  const body = element.querySelector<HTMLElement>(".body")!;
  body.textContent = text;
  const spots = docked.matches ? DOCKED : (SPOTS[document.body.dataset.at ?? ""] ?? SPOTS.hero!);
  const [left, top] = spots[opened % spots.length]!;
  const shift = Math.floor(opened++ / spots.length) % 3;
  element.style.left = `min(${left + shift * 0.8}vw, 100vw - 290px)`;
  element.style.top = `${top + shift * 4}vh`;
  floating.append(element);
  if (floating.querySelectorAll(".window").length > 4) floating.querySelector(".window")?.remove();
  remember(() => element.isConnected && element.remove());
  return body;
}
export const closeWindow = () => [...floating.querySelectorAll(".window")].at(-1)?.remove();
/** Each scene starts clean, so Undo never reaches back into the one before. */
export function clearScene() {
  floating.replaceChildren();
  undos.length = 0;
  typing++;
  title.classList.remove("typing");
  if (words !== t.hero.title) setTitle((words = t.hero.title));
}

export const notes = () => void openWindow(t.window.notes, t.window.notesBody);
export async function message() {
  const body = openWindow(t.window.message);
  for (const letter of t.window.messageBody) {
    body.textContent += letter;
    await wait(20);
  }
}
export async function deploy() {
  const body = openWindow(t.window.terminal, "", "shell");
  const print = (className: string, textContent: string) => {
    const line = Object.assign(document.createElement("p"), { className, textContent });
    body.append(line);
    return line;
  };
  print("prompt", "./deploy.sh");
  for (const [doing, done] of t.terminal) {
    await wait(260);
    const line = print("doing", doing!);
    await wait(620);
    line.className = "ok";
    line.textContent = done!;
  }
  await wait(260);
  print("live", t.live);
}
export function screenshot() {
  sound.shutter();
  const flash = Object.assign(document.createElement("div"), { className: "flash" });
  document.body.append(flash);
  setTimeout(() => flash.remove(), 400);
  floating.querySelector(".shot")?.remove();
  // The thumbnail is the real first screen, drawn small.
  const shot = Object.assign(document.createElement("div"), { className: "shot", inert: true });
  const copy = title.cloneNode(true) as HTMLElement;
  copy.classList.remove("typing");
  const phone = $("#phone .glass").cloneNode(true) as HTMLElement;
  phone.className = "mini";
  phone.style.setProperty("--side", "15px");
  shot.style.background = colour;
  shot.append(copy, phone);
  floating.append(shot);
  setTimeout(() => shot.remove(), 4000);
}
