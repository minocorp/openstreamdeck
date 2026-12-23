import { BRAND } from "./colors";
import { Deck, type Key } from "./deck";
import { $, calm, docked, os, t } from "./device";
import { colour, flood, remember } from "./effects";
import { gridPicker } from "./grid";
import { maker } from "./maker";
import { pairing } from "./pair";
import { PROFILES } from "./profiles";
import { sound } from "./sound";
import { Stage } from "./stage";

document.documentElement.dataset.os = os;

const said = $("#said");
let quiet = 0;
function say(text: string, ms = 2600) {
  said.textContent = text;
  clearTimeout(quiet);
  quiet = window.setTimeout(() => (said.textContent = ""), ms);
}

let presses = 0;
let typed = false;
function pressed(key: Key, at: DOMRect, index: number) {
  sound.click();
  if (key.effect) say(t.said(key.title, key.effect));
  // The three letter rows of a keyboard are a deck as well. Say so once, after a few clicks.
  if (++presses === 3 && !typed && !docked.matches) setTimeout(() => say(t.hint, 5000), 1800);
  if (key.color) {
    const before = colour;
    if (before !== key.color) remember(() => flood(before));
    flood(key.color, { x: at.x + at.width / 2, y: at.y + at.height / 2 });
  }
  pair.mirror(key);
  if (stage.scene === "private") send(key.color ?? BRAND);
  if (stage.scene === "make" && deck.keys === PROFILES.make.keys) editor.select(index);
}

const deck = new Deck($(".deck"), t.key.back, {
  press: pressed,
  change() {
    stage.fit(deck.profile.grid);
    pair.share();
  },
});
const pair = pairing(deck);
const stage = new Stage(deck, (scene) => {
  if (scene === "make") editor.show();
  if (scene === "private" || scene === "pair") pair.prepare();
});
const editor = maker(deck, () => stage.scene === "make" && deck.keys === PROFILES.make.keys);
gridPicker((profile) => stage.setGrid(profile));

/* In the privacy scene a press travels along the wire and reaches the computer. */
function send(paint: string) {
  const dot = $(".wire i");
  const arrive = () => ($(".screen span").style.background = paint);
  if (calm.matches || docked.matches) return arrive();
  dot.style.background = paint;
  dot.animate({ left: ["0", "calc(100% - 24px)"], opacity: [1, 1] }, { duration: 320, easing: "cubic-bezier(.77,0,.175,1)" }).finished.then(arrive, () => {});
}

/* Keyboard. It goes by where a key is, so it also works while a Korean input method is on. */
const ROWS = ["QWERTYUI", "ASDFGHJK", "ZXCVBNM"];
addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  if ((event.target as Element).closest?.("input[type=text], input:not([type]), textarea")) return;
  if (!event.code.startsWith("Key")) return;
  const row = ROWS.findIndex((letters) => letters.includes(event.code[3]!));
  const column = ROWS[row]?.indexOf(event.code[3]!) ?? -1;
  const { columns, rows } = deck.profile.grid;
  if (row < 0 || row >= rows || column >= columns) return;
  typed = true;
  deck.tap(row * columns + column);
});

/* A press on a paired phone may not start sound by itself, so the first touch of this page allows it. */
for (const touch of ["pointerdown", "keydown"]) addEventListener(touch, () => sound.unlock(), { once: true });

/* Links inside the page cut straight there. The phone glides over, and the page takes its new colour. */
document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
  const section = link && document.getElementById(link.hash.slice(1));
  if (!link || !section) return;
  event.preventDefault();
  history.replaceState(null, "", link.hash === "#top" ? location.pathname : link.hash);
  if (section.dataset.scene) {
    scrollTo({ top: section.offsetTop, behavior: "instant" });
    if (!calm.matches) $("main").animate({ opacity: [0, 1] }, { duration: 260, easing: "ease-out" });
  }
  section.focus({ preventScroll: true });
});

/* A visitor on a phone can send the page to the computer it is about. */
const sender = $("#send");
sender.hidden = !navigator.share;
sender.addEventListener("click", () => void navigator.share({ title: document.title, url: location.origin + location.pathname }).catch(() => {}));

/* The visitor's own system comes first in its list of downloads. */
const own = document.querySelector(`[data-for="${os}"]`);
own?.parentElement?.prepend(own);

/* Opening: the blue key of the app icon gets its first press, and its blue becomes the page. */
stage.start();
if (scrollY < innerHeight / 2) {
  const opening = () => {
    const key = $(".deck").children[7] as HTMLElement | undefined;
    if (stage.scene !== "hero" || !key || presses) return;
    key.classList.add("down");
    setTimeout(() => key.classList.remove("down"), 140);
    const box = key.getBoundingClientRect();
    flood(BRAND, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  };
  setTimeout(opening, 500);
}
