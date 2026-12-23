import { TEXT } from "./text";

const agent = navigator.userAgent;
export const os = /iPhone|iPad/.test(agent) || (agent.includes("Mac") && navigator.maxTouchPoints > 1) ? "ios" : agent.includes("Android") ? "android" : agent.includes("Windows") ? "windows" : "mac";

export const t = document.documentElement.lang === "ko" ? TEXT.ko : TEXT.en;

/** Names a shortcut the way the visitor's own computer does. */
export const keys = (mac: string, windows: string) => t.effect.keys(os === "windows" ? windows : mac);

export const calm = matchMedia("(prefers-reduced-motion: reduce)");
/** On an upright phone the deck docks at the bottom instead of being drawn as a phone. */
export const docked = matchMedia("(max-width: 819px) and (min-height: 480px)");

export const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
