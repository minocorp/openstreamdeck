import { readFileSync } from "node:fs";
import { DECKS, label } from "./shots.mjs";
const icons = JSON.parse(readFileSync(new URL("../../desktop/assets/phosphor-fill.json", import.meta.url), "utf8"));
export const icon = (name) => { if (!icons[name]) throw new Error(`No Phosphor icon named ${name}`); return `<svg viewBox="0 0 256 256" fill="currentColor">${icons[name]}</svg>`; };
export const cap = (k, locale, down) => `<span class="cap ${down ? "down" : ""} ${k.name ? "" : "bare"}" style="${k.color ? `--key:${k.color}` : ""}"><span class="art">${k.ok ? '<i class="ok"></i>' : k.nest ? `<i class="nest">${k.nest.map((c) => `<i style="background:${c}"></i>`).join("")}</i>` : icon(k.icon)}</span><span class="title">${label(locale, k.name) || k.text || ""}</span></span>`;
export const deck = (name, locale, side) => { const d = DECKS[name]; return `<div class="deck" style="--cols:${d.cols};--side:${side}px">${d.keys.map((k, i) => cap(k, locale, i === d.down)).join("")}</div>`; };
export const css = readFileSync(new URL("./base.css", import.meta.url), "utf8");
export const page = (body, extra = "") => `<!DOCTYPE html><meta charset="utf-8"><style>${css}${extra}</style>${body}`;
