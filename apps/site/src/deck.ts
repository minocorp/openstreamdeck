import icons from "virtual:icons";
import type { Face, Grid } from "./protocol";

export type Key = {
  title: string;
  icon?: string;
  emoji?: string;
  color?: string;
  /** What the press does, said as the app would. */
  effect?: string;
  run?: () => unknown;
  folder?: Key[];
};
export type Profile = { grid: Grid; keys: (Key | null)[] };

const extraIcons: Record<string, string> = {};
let allIconsPromise: Promise<boolean> | null = null;
const SAFE_HEX = /^#[0-9A-Fa-f]{6}$/;

function lookupIcon(name: string): string {
  if (Object.hasOwn(icons, name)) return icons[name] ?? "";
  if (Object.hasOwn(extraIcons, name)) return extraIcons[name] ?? "";
  return "";
}

export async function ensureIconsForFaces(faces: (Face | null)[]): Promise<boolean> {
  const needsMore = faces.some((f) => f?.icon && !lookupIcon(f.icon));
  if (!needsMore) return false;
  allIconsPromise ??= fetch("/phosphor-fill.json")
    .then((res) => (res.ok ? (res.json() as Promise<Record<string, string>>) : null))
    .then((data) => {
      if (!data) return false;
      Object.assign(extraIcons, data);
      return true;
    })
    .catch(() => false);
  return allIconsPromise;
}

export const icon = (name: string) => `<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${lookupIcon(name)}</svg>`;

export const face = ({ title, icon, emoji, color, folder }: Key): Face => ({
  title,
  icon,
  emoji,
  color,
  children: folder?.slice(0, 4).map((child) => child.color ?? null),
});

const DARK = "rgb(255 255 255 / .16)";
export function drawKey(button: HTMLElement, { title, icon: name, emoji, color, children }: Face) {
  const safeColor = color && SAFE_HEX.test(color) ? color : "";
  button.style.setProperty("--key", safeColor);
  button.classList.toggle("folder", Boolean(children));
  const art = document.createElement("span");
  art.className = "art";
  if (children) {
    const nest = document.createElement("i");
    nest.className = "nest";
    for (const child of children) {
      const dot = document.createElement("i");
      dot.style.background = child && SAFE_HEX.test(child) ? child : DARK;
      nest.append(dot);
    }
    art.append(nest);
  } else if (emoji) {
    const span = document.createElement("span");
    span.className = "emoji";
    span.textContent = emoji;
    art.append(span);
  } else if (name) {
    art.innerHTML = icon(name);
  }
  const label = Object.assign(document.createElement("span"), { className: "title", textContent: title });
  const cap = Object.assign(document.createElement("span"), { className: "cap" });
  cap.append(art, label, Object.assign(document.createElement("span"), { className: "mark" }));
  button.replaceChildren(cap);
}

export async function showResult(button: HTMLElement, work: unknown) {
  const slow = work instanceof Promise;
  if (slow) button.dataset.status = "running";
  await work;
  button.dataset.status = "ok";
  clearTimeout(Number(button.dataset.timer));
  button.dataset.timer = String(setTimeout(() => delete button.dataset.status, slow ? 900 : 420));
}

export class Deck {
  profile!: Profile;
  private folder: Key[] | null = null;
  private buttons: (HTMLButtonElement | null)[] = [];

  constructor(
    readonly root: HTMLElement,
    private readonly back: string,
    private readonly on: { press: (key: Key, at: DOMRect, index: number) => void; change: () => void },
  ) {}

  get keys(): (Key | null)[] {
    if (!this.folder) return this.profile.keys;
    return [{ title: this.back, icon: "arrow-left", run: () => this.open(null) }, ...this.folder];
  }

  get faces(): (Face | null)[] {
    const { columns, rows } = this.profile.grid;
    return Array.from({ length: columns * rows }, (_, index) => {
      const key = this.keys[index];
      return key ? face(key) : null;
    });
  }

  show(profile: Profile) {
    if (profile === this.profile && !this.folder) return;
    this.profile = profile;
    this.folder = null;
    this.draw();
  }

  press(index: number) {
    const key = this.keys[index];
    const button = this.buttons[index];
    if (!key || !button) return;
    this.on.press(key, button.getBoundingClientRect(), index);
    if (key.folder) return this.open(key.folder);
    const work = key.run?.();
    if (button.isConnected) void showResult(button, work);
  }

  /** Shows a press that came from the keyboard or from a phone. */
  tap(index: number) {
    const button = this.buttons[index];
    button?.classList.add("down");
    setTimeout(() => button?.classList.remove("down"), 110);
    this.press(index);
  }

  /** Draws one key again after it was edited. */
  redraw(index: number) {
    const key = this.keys[index];
    const button = this.buttons[index];
    if (key && button) drawKey(button, face(key));
    this.on.change();
  }

  light(index: number | null) {
    this.buttons.forEach((button, at) => button?.classList.toggle("lit", at === index));
  }

  private open(folder: Key[] | null) {
    this.folder = folder;
    this.draw();
  }

  private draw() {
    const { columns, rows } = this.profile.grid;
    const focused = this.root.contains(document.activeElement);
    this.root.style.setProperty("--columns", String(columns));
    this.root.style.setProperty("--rows", String(rows));
    this.buttons = [];
    const cells = this.faces.map((look, index) => {
      const cell = document.createElement(look ? "button" : "span");
      cell.className = look ? "key" : "key empty";
      cell.style.setProperty("--delay", `${((index % columns) + Math.floor(index / columns)) * 14}ms`);
      const button = look && cell instanceof HTMLButtonElement ? cell : null;
      this.buttons.push(button);
      if (look && button) {
        button.type = "button";
        drawKey(button, look);
        button.addEventListener("click", () => this.press(index));
      }
      return cell;
    });
    this.root.replaceChildren(...cells);
    if (focused) this.buttons.find(Boolean)?.focus({ preventScroll: true });
    this.on.change();
  }
}
