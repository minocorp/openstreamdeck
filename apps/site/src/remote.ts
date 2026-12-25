import { drawKey, ensureIconsForFaces, showResult } from "./deck";
import { os } from "./device";
import { connect } from "./link";
import { CLOSED, type ToPage, type ToPhone } from "./protocol";
import { upright } from "./layout";
import { APP_STORE } from "./site";
import { TEXT } from "./text";

const locale = navigator.language.startsWith("ko") ? "ko" : "en";
const t = TEXT[locale].remote;
document.documentElement.lang = locale;
document.title = t.title;

const root = document.querySelector<HTMLElement>(".deck")!;
const state = document.querySelector<HTMLElement>("#state")!;
const get = document.querySelector<HTMLAnchorElement>("#get")!;
get.textContent = t.get;
get.href = os === "ios" ? APP_STORE : os === "android" ? "/download/android" : `${TEXT[locale].path}#download`;

const say = (text: string) => {
  state.textContent = text;
  document.body.classList.toggle("off", text !== "");
};
say(t.connecting);

let deck: ToPhone | undefined;
function draw() {
  if (!deck) return;
  const { columns, rows, order } = upright(deck.grid, innerWidth, innerHeight);
  root.style.setProperty("--columns", String(columns));
  root.style.setProperty("--rows", String(rows));
  root.replaceChildren(
    ...order.map((index) => {
      const look = deck!.faces[index];
      const cell = document.createElement(look ? "button" : "span");
      cell.className = look ? "key" : "key empty";
      if (!look) return cell;
      drawKey(cell, look);
      cell.addEventListener("click", () => {
        navigator.vibrate?.(12);
        void keepAwake();
        if (page?.send({ type: "press", index })) void showResult(cell, null);
      });
      return cell;
    }),
  );
}
addEventListener("resize", draw);

/** A deck that goes dark is no use, so the screen stays on once a key was pressed. */
let awake: WakeLockSentinel | undefined;
async function keepAwake() {
  if (awake && !awake.released) return;
  awake = await navigator.wakeLock?.request("screen").catch(() => undefined);
}

const ENDS: Record<number, string> = { [CLOSED.noPage]: t.noPage, [CLOSED.replaced]: t.replaced, [CLOSED.expired]: t.expired };
const room = location.hash.slice(1);
const page = /^[0-9a-f]{32}$/.test(room) ? join() : undefined;
if (!page) say(t.noPage);
function join() {
  return connect<ToPhone, ToPage>(room, "phone", {
    message(message) {
      if (message.type === "deck") {
        deck = message;
        draw();
        say("");
        void ensureIconsForFaces(message.faces).then((loaded) => loaded && draw());
      } else if (message.type === "left") say(t.left);
    },
    drop: () => say(t.reconnecting),
    end: (code) => say(ENDS[code] ?? t.noPage),
  });
}
