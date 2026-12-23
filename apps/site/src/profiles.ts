import { editor, say, toggleCall } from "./apps";
import { BRAND, COLOR, type ColorName } from "./colors";
import type { Key, Profile } from "./deck";
import { $, keys, t } from "./device";
import { closeWindow, deploy, lights, message, notes, screenshot, typeReply, undo, zoomBy } from "./effects";
import { APP_STORE, REPOSITORY } from "./site";
import { sound } from "./sound";

const { red, mustard, green, teal, blue, purple, pink } = COLOR;
const k = t.key;
const media = t.effect.media;
/** A download leaves the page where it is. */
const get = (system: string) => () => location.assign(`/download/${system}`);
/** Browsers block a new tab when the press came from a paired phone, so then the link opens here. */
const visit = (url: string) => () => (navigator.userActivation?.isActive === false ? location.assign(url) : void open(url, "_blank", "noopener"));
export const go = (id: string) => $<HTMLAnchorElement>(`header a[href="#${id}"]`).click();

const play: Key = { title: k.play, icon: "play-pause", color: BRAND, effect: media, run: () => sound.toggle() };
const next: Key = { title: k.next, icon: "skip-forward", effect: media, run: () => sound.skip(1) };
const previous: Key = { title: k.previous, icon: "skip-back", effect: media, run: () => sound.skip(-1) };
const mute: Key = { title: k.mute, icon: "speaker-slash", effect: media, run: () => sound.mute() };
const colors: Key[] = Object.entries(COLOR).map(([name, color]) => ({ title: t.color[name as ColorName], color, icon: "palette", effect: t.effect.color }));

const small = { columns: 3, rows: 2 };
const home: Profile = {
  grid: { columns: 5, rows: 3 },
  keys: [
    { title: k.reply, icon: "chat-circle-text", color: pink, effect: t.effect.text, run: typeReply },
    { title: k.undo, icon: "arrow-u-up-left", effect: keys("⌘Z", "Ctrl+Z"), run: () => void undo() },
    { title: k.screenshot, icon: "camera", effect: keys("⌘⇧3", "Win+PrtScn"), run: screenshot },
    { title: k.notes, icon: "note-pencil", color: mustard, effect: t.effect.app, run: notes },
    { title: k.colors, folder: colors, effect: t.effect.folder },
    { title: k.deploy, icon: "rocket-launch", color: red, effect: t.effect.shell, run: deploy },
    previous,
    play,
    next,
    mute,
    { title: k.zoomIn, icon: "magnifying-glass-plus", effect: keys("⌘+", "Ctrl++"), run: () => zoomBy(0.12) },
    { title: k.zoomOut, icon: "magnifying-glass-minus", effect: keys("⌘−", "Ctrl+−"), run: () => zoomBy(-0.12) },
    { title: k.lights, icon: "lightbulb", effect: keys("⌃⌥L", "Ctrl+Alt+L"), run: lights },
    { title: k.close, icon: "x-square", effect: keys("⌘W", "Ctrl+W"), run: () => void closeWindow() },
    { title: t.download, icon: "download-simple", color: green, effect: t.effect.link, run: () => go("download") },
  ],
};
const music: Profile = {
  grid: small,
  keys: [
    previous,
    play,
    next,
    { title: k.quieter, icon: "speaker-low", effect: media, run: () => sound.louder(-0.1) },
    mute,
    { title: k.louder, icon: "speaker-high", effect: media, run: () => sound.louder(0.1) },
  ],
};
const code: Profile = {
  grid: small,
  keys: [
    { title: k.comment, icon: "text-align-left", effect: keys("⌘/", "Ctrl+/"), run: editor.comment },
    { title: k.newTest, icon: "magic-wand", color: purple, effect: t.effect.text, run: editor.snippet },
    { title: k.runTests, icon: "check-circle", color: green, effect: t.effect.shell, run: editor.test },
    { title: k.commit, icon: "git-commit", color: blue, effect: t.effect.shell, run: editor.commit },
    play,
    mute,
  ],
};
const call: Profile = {
  grid: small,
  keys: [
    { title: k.mic, icon: "microphone", color: BRAND, effect: keys("⌘⇧A", "Alt+A"), run: toggleCall("mic") },
    { title: k.camera, icon: "video-camera", effect: keys("⌘⇧V", "Alt+V"), run: toggleCall("camera") },
    { title: k.hand, icon: "hand-palm", color: mustard, effect: keys("⌥Y", "Alt+Y"), run: toggleCall("hand") },
    { title: k.share, icon: "monitor-arrow-up", color: green, effect: keys("⌘⇧S", "Alt+S"), run: toggleCall("share") },
    { title: k.onMyWay, icon: "chat-text", effect: t.effect.text, run: say },
    { title: k.leave, icon: "phone-disconnect", color: red, effect: keys("⌘W", "Alt+Q"), run: toggleCall("here") },
  ],
};
/** The keys the visitor edits. Their order is the order of `text.make.kinds`. */
const make: Profile = {
  grid: small,
  keys: [
    { title: t.make.names[0]!, icon: "camera", color: blue, effect: keys("⌘⇧3", "Win+PrtScn"), run: screenshot },
    { title: t.make.names[1]!, icon: "note-pencil", color: mustard, effect: t.effect.app, run: notes },
    { title: t.make.names[2]!, icon: "chat-text", color: pink, effect: t.effect.text, run: message },
    { title: t.make.names[3]!, icon: "play-pause", color: purple, effect: media, run: () => sound.toggle() },
    { title: t.make.names[4]!, icon: "rocket-launch", color: red, effect: t.effect.shell, run: deploy },
    { title: t.make.names[5]!, effect: t.effect.folder, folder: colors.slice(0, 5) },
  ],
};
const download: Profile = {
  grid: small,
  keys: [
    { title: "Mac", icon: "apple-logo", color: BRAND, effect: t.effect.link, run: get("mac") },
    { title: "Windows", icon: "windows-logo", color: teal, effect: t.effect.link, run: get("windows") },
    { title: "iPhone", icon: "device-mobile", color: purple, effect: t.effect.link, run: visit(APP_STORE) },
    { title: "Android", icon: "android-logo", color: green, effect: t.effect.link, run: get("android") },
    { title: "GitHub", icon: "github-logo", effect: t.effect.link, run: visit(REPOSITORY) },
    { title: k.top, icon: "house", effect: keys("⌘↑", "Ctrl+Home"), run: () => go("top") },
  ],
};

export const PROFILES = { home, music, code, call, make, download };
