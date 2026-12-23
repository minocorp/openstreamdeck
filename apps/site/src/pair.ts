import type { Deck, Key } from "./deck";
import { drawKey, face } from "./deck";
import { $, t } from "./device";
import { connect, newRoom } from "./link";
import { CLOSED, type ToPage, type ToPhone } from "./protocol";

/** Shows the code, and turns the phone that scans it into this page's deck. */
export function pairing(deck: Deck) {
  const card = $("#card");
  const note = $("#pair-note");
  let link: ReturnType<typeof connect<ToPage, ToPhone>> | undefined;
  let linked = false;

  const say = (text: string, action?: { label: string; run: () => void }) => {
    const line = Object.assign(document.createElement("p"), { textContent: text });
    card.replaceChildren(line);
    if (!action) return;
    const button = Object.assign(document.createElement("button"), { type: "button", className: "cta dark", textContent: action.label });
    button.addEventListener("click", action.run);
    card.append(button);
  };

  async function showCode(url: string) {
    const loaded = await import("qrcode-generator").catch(() => null);
    if (!loaded) return say(t.pair.offline);
    const qrcode = loaded.default;
    const code = qrcode(0, "M");
    code.addData(url);
    code.make();
    card.innerHTML = code.createSvgTag({ scalable: true, margin: 0 });
    const image = card.querySelector("svg")!;
    image.setAttribute("role", "img");
    image.setAttribute("aria-label", t.pair.code);
    // A phone can't reach a page that is only served to this computer.
    if (!["localhost", "127.0.0.1"].includes(location.hostname)) return;
    card.append(Object.assign(document.createElement("a"), { href: url, target: "_blank", textContent: t.pair.window }));
  }

  function start() {
    link?.close();
    const room = newRoom();
    const url = `${location.origin}/deck#${room}`;
    note.textContent = "";
    link = connect<ToPage, ToPhone>(room, "page", {
      message(message) {
        if (message.type === "press") return deck.tap(message.index);
        const was = linked;
        linked = message.type === "joined";
        if (linked) {
          note.textContent = t.pair.linked;
          card.classList.add("live");
          if (!was) say(t.pair.waiting);
          share();
        } else {
          note.textContent = t.pair.lost;
          card.classList.remove("live");
          void showCode(url);
        }
      },
      drop() {
        if (!linked) return;
        unlink();
        void showCode(url);
      },
      end(code) {
        unlink();
        say(code === CLOSED.expired ? t.pair.expired : t.pair.offline, { label: t.pair.renew, run: start });
      },
    });
    void showCode(url);
  }

  function unlink() {
    linked = false;
    card.classList.remove("live");
    note.textContent = "";
  }

  const share = () => void (linked && link?.send({ type: "deck", grid: deck.profile.grid, faces: deck.faces }));

  return {
    share,
    /** Connects when the visitor gets near the code, so other visitors cost the relay nothing. */
    prepare() {
      if (!link && getComputedStyle(card).display !== "none") start();
    },
    /** While a phone is connected the card shows the key it pressed last. */
    mirror(key: Key) {
      if (!linked) return;
      const mirror = Object.assign(document.createElement("div"), { className: "key pressed" });
      drawKey(mirror, face(key));
      card.replaceChildren(mirror);
    },
  };
}
