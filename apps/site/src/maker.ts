import type { Deck, Key } from "./deck";
import { icon } from "./deck";
import { $ } from "./device";
import { PROFILES } from "./profiles";

const ICONS = "camera note-pencil chat-text play-pause rocket-launch star heart lightning music-note coffee robot house".split(" ");

/** The scene where a visitor edits a key and sees it change on the phone. */
export function maker(deck: Deck, active: () => boolean) {
  const form = $<HTMLFormElement>("#maker");
  const name = $<HTMLInputElement>("#key-name");
  const kinds = [...document.querySelectorAll<HTMLButtonElement>(".kind")];
  const icons = $("#maker-icons");
  icons.insertAdjacentHTML("beforeend", ICONS.map((each) => `<label><input type="radio" name="icon" value="${each}" aria-label="${each.replaceAll("-", " ")}" />${icon(each)}</label>`).join(""));
  let selected = -1;
  const key = () => PROFILES.make.keys[selected] as Key;

  function select(index: number) {
    if (index !== selected) {
      selected = index;
      kinds.forEach((button, at) => (button.ariaExpanded = String(at === index)));
      kinds[index]!.nextElementSibling!.append(form);
      name.value = key().title;
      for (const input of form.querySelectorAll<HTMLInputElement>("[type=radio]")) input.checked = input.value === ((input.name === "color" ? key().color : key().icon) ?? "");
      // A folder shows the keys inside it, so it has no icon or colour of its own here.
      icons.hidden = Boolean(key().folder);
    }
    if (active()) deck.light(index);
  }
  kinds.forEach((button, index) => button.addEventListener("click", () => select(index)));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    name.blur();
  });
  form.addEventListener("input", () => {
    const data = new FormData(form);
    key().title = String(data.get("title"));
    key().color = String(data.get("color") ?? "") || undefined;
    if (!key().folder) key().icon = String(data.get("icon") ?? "") || undefined;
    if (active()) {
      deck.redraw(selected);
      deck.light(selected);
    }
  });
  select(0);
  return { select, show: () => deck.light(selected) };
}
