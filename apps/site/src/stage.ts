import { BRAND, COLOR, INK } from "./colors";
import type { Deck, Profile } from "./deck";
import { $, calm, docked } from "./device";
import { clearScene, fill, flood } from "./effects";
import { fillGrid } from "./grid";
import { PROFILES } from "./profiles";
import type { Grid } from "./protocol";

type Pose = { x: number; y: number; scale: number; tilt: number; turn: number; roll: number };
type Scene = { pose: () => Pose; profile: () => Profile; colour: () => string };
export type SceneName = "hero" | "front" | "make" | "grid" | "private" | "pair" | "download";
const APPS = ["music", "code", "call"] as const;
const APP_COLOUR = { music: COLOR.purple, code: COLOR.teal, call: COLOR.green };

const phone = $("#phone");
const slab = $(".slab");
const claim = $(".claim");
const front = $("#front");
const sections = [...document.querySelectorAll<HTMLElement>("[data-scene]")];
const windows = APPS.map((name) => $(`[data-app="${name}"]`));

/** Where the phone is, which profile it shows and what colour the page has, for each part of the page. */
export class Stage {
  scene: SceneName | "" = "";
  private app: (typeof APPS)[number] = "music";
  private gridProfile = fillGrid({ columns: 5, rows: 3 });
  private size = { width: 1, height: 1 };
  private readonly now: Pose = { x: 0, y: 0, scale: 1, tilt: 0, turn: 0, roll: 0 };
  private readonly lean = { x: 0, y: 0 };
  private last = { time: 0, top: scrollY };
  private frame = 0;

  constructor(
    private readonly deck: Deck,
    private readonly enter: (scene: SceneName) => void,
  ) {
    windows.forEach((element, index) =>
      element.addEventListener("click", (event) => {
        if (element.dataset.depth === "0") return;
        event.preventDefault();
        scrollTo({ top: front.offsetTop + ((index + 0.5) / APPS.length) * (front.offsetHeight - innerHeight), behavior: calm.matches ? "auto" : "smooth" });
      }),
    );
    // Eight layers a few pixels apart make the phone solid from every side it turns to.
    slab.prepend(...Array.from({ length: 8 }, (_, depth) => Object.assign(document.createElement("i"), { className: "layer", style: `--depth:${depth}` })), Object.assign(document.createElement("i"), { className: "shade" }));
    addEventListener("scroll", () => this.wake(), { passive: true });
    addEventListener("resize", () => {
      this.fit(this.deck.profile.grid);
      this.wake();
    });
    addEventListener("pointermove", (event) => {
      if (event.pointerType !== "mouse" || calm.matches || docked.matches) return;
      this.lean.x = (event.clientX / innerWidth - 0.5) * 7;
      this.lean.y = (0.5 - event.clientY / innerHeight) * 5;
      this.wake();
    });
  }

  start() {
    this.bringForward(0);
    this.settle();
    Object.assign(this.now, this.target().pose);
    this.wake();
    // From here on a new size is animated. The first one is not.
    setTimeout(() => phone.classList.add("ready"), 100);
  }

  /** Sizes the phone to its grid, as the app does: it turns, and a squarer grid gets a tablet. */
  fit({ columns, rows }: Grid) {
    const across = columns * 1.1 - 0.1;
    const down = rows * 1.1 - 0.1;
    let side: number;
    if (docked.matches) {
      side = Math.min((Math.min(innerWidth, 560) - 28) / across, (innerHeight * (rows > 3 ? 0.42 : 0.3)) / down);
      this.size = { width: innerWidth, height: side * down + 26 };
    } else {
      const long = Math.min(innerWidth * 0.62, innerHeight * 1.02, 1040);
      const ratio = columns / rows;
      const shape = ratio >= 1.45 ? "wide" : ratio <= 0.69 ? "tall" : "tablet";
      phone.dataset.shape = shape;
      if (shape === "wide") this.size = { width: long, height: long / 2.05 };
      else if (shape === "tall") this.size = { width: (long * 0.86) / 2.05, height: long * 0.86 };
      else this.size = ratio >= 1 ? { width: long * 0.84, height: long * 0.66 } : { width: long * 0.62, height: long * 0.8 };
      side = Math.min((this.size.width - 62) / across, (this.size.height - 44) / down);
    }
    const { style } = document.documentElement;
    style.setProperty("--w", `${this.size.width}px`);
    style.setProperty("--h", `${this.size.height}px`);
    phone.style.setProperty("--side", `${side}px`);
    this.wake();
  }

  setGrid(profile: Profile) {
    this.gridProfile = profile;
    if (this.scene === "grid") this.deck.show(profile);
  }

  private within = (width: number, height: number) => Math.min((innerWidth * width) / this.size.width, (innerHeight * height) / this.size.height, 1.15);

  private readonly scenes: Record<SceneName, Scene> = {
    hero: {
      pose: () => {
        // Under the words, taking a share of the spare height in a tall window.
        const scale = this.within(0.76, 0.52);
        const height = this.size.height * scale;
        const top = claim.offsetTop + claim.offsetHeight;
        return { x: 0, y: top + Math.max(30, (innerHeight - top - height) * 0.38) + (height - innerHeight) / 2, scale, tilt: 18, turn: 0, roll: 0 };
      },
      profile: () => PROFILES.home,
      colour: () => BRAND,
    },
    front: {
      pose: () => ({ x: -innerWidth * 0.245, y: innerHeight * 0.22, scale: this.within(0.38, 0.42), tilt: 14, turn: 14, roll: -2 }),
      profile: () => PROFILES[this.app],
      colour: () => APP_COLOUR[this.app],
    },
    make: {
      pose: () => ({ x: innerWidth * 0.225, y: 0, scale: this.within(0.46, 0.7), tilt: 10, turn: -17, roll: 3 }),
      profile: () => PROFILES.make,
      colour: () => COLOR.pink,
    },
    grid: {
      pose: () => ({ x: innerWidth * 0.225, y: innerHeight * 0.03, scale: this.within(0.46, 0.8), tilt: 8, turn: -11, roll: 0 }),
      profile: () => this.gridProfile,
      colour: () => COLOR.orange,
    },
    private: {
      // A low screen has no room under the words.
      pose: () => (innerHeight < 480 ? this.scenes.grid.pose() : { x: -innerWidth * 0.27, y: innerHeight * 0.22, scale: this.within(0.32, 0.4), tilt: 18, turn: 10, roll: 0 }),
      profile: () => PROFILES.home,
      colour: () => INK,
    },
    pair: {
      pose: () => ({ x: -innerWidth * 0.2, y: innerHeight * 1.1, scale: this.within(0.4, 0.5), tilt: 50, turn: 0, roll: -20 }),
      profile: () => PROFILES.home,
      colour: () => BRAND,
    },
    download: {
      pose: () => ({ x: innerWidth * 0.235, y: -innerHeight * 0.02, scale: this.within(0.44, 0.7), tilt: 12, turn: -14, roll: 2 }),
      profile: () => PROFILES.download,
      colour: () => COLOR.green,
    },
  };

  /** Between two sections the phone is part of the way from one pose to the next. */
  private target() {
    const top = scrollY;
    const index = Math.max(0, sections.findLastIndex((section) => section.offsetTop <= top + 1));
    const here = sections[index]!;
    const next = sections[index + 1] ?? here;
    const raw = Math.min(1, Math.max(0, (top - (here.offsetTop + here.offsetHeight - innerHeight)) / innerHeight));
    // It keeps clear of the next heading: it arrives early, or ducks below the screen if its place is under the heading.
    const ducks = next !== here && (next.dataset.scene === "front" || (next.dataset.scene === "private" && innerHeight >= 480));
    const way = ducks ? raw : Math.min(1, raw / 0.7);
    const blend = way * way * (3 - 2 * way);
    const from = this.scenes[here.dataset.scene as SceneName].pose();
    const to = this.scenes[next.dataset.scene as SceneName].pose();
    const pose = { ...from };
    for (const part of Object.keys(from) as (keyof Pose)[]) pose[part] += (to[part] - from[part]) * blend;
    if (ducks) pose.y += Math.sin(Math.PI * way) * innerHeight * 0.55;
    return { pose, scene: (raw > 0.5 ? next : here).dataset.scene as SceneName };
  }

  private settle() {
    const { scene } = this.target();
    if (scene === "front") this.bringForward(Math.min(2, Math.max(0, Math.floor(((scrollY - front.offsetTop) / (front.offsetHeight - innerHeight)) * 3))));
    const at = scene === "front" ? scene + this.app : scene;
    if (at === this.shown) return;
    const first = this.shown === "";
    this.shown = at;
    const moved = this.scene !== scene;
    this.scene = scene;
    document.body.dataset.at = scene;
    this.deck.show(this.scenes[scene].profile());
    if (first) {
      // The first screen starts dark, for its opening.
      if (scene !== "hero") fill(this.scenes[scene].colour());
    } else {
      if (moved) clearScene();
      const box = slab.getBoundingClientRect();
      flood(this.scenes[scene].colour(), { x: box.x + box.width / 2, y: Math.min(innerHeight, box.y + box.height / 2) });
    }
    this.enter(scene);
  }
  private shown = "";

  private bringForward(index: number) {
    this.app = APPS[index]!;
    windows.forEach((element, at) => {
      const depth = (at - index + APPS.length) % APPS.length;
      element.dataset.depth = String(depth);
      element.style.zIndex = String(3 - depth);
    });
  }

  private wake() {
    if (this.frame) return;
    this.last = { time: performance.now(), top: scrollY };
    this.frame = requestAnimationFrame(this.render);
  }

  // Runs only while something moves.
  private render = (time: number) => {
    const passed = Math.max(1, time - this.last.time);
    const speed = Math.abs(scrollY - this.last.top) / passed;
    this.last = { time, top: scrollY };
    // A fast scroll passes scenes by. Only the one it slows down at takes over the deck and the page.
    const passing = speed > 5;
    if (!passing) this.settle();

    let rest = 0;
    if (!docked.matches) {
      const { pose } = this.target();
      pose.tilt += this.lean.y;
      pose.turn += this.lean.x;
      const follow = calm.matches ? 1 : 1 - Math.exp(-passed / 110);
      for (const part of Object.keys(pose) as (keyof Pose)[]) {
        const gap = pose[part] - this.now[part];
        this.now[part] += gap * follow;
        rest = Math.max(rest, Math.abs(gap) * (part === "scale" ? 500 : 1));
      }
      const { x, y, scale, tilt, turn, roll } = this.now;
      slab.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale}) rotateX(${tilt}deg) rotateY(${turn}deg) rotateZ(${roll}deg)`;
    } else slab.style.transform = "";
    this.frame = passing || speed > 0 || rest > 0.05 ? requestAnimationFrame(this.render) : 0;
  };
}
