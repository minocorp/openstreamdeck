import type { Text } from "./text.ts";

/** Everything the heading font has to draw. The Korean font file holds these characters and no others. */
export const voice = (t: Text) =>
  [t.hero.title, t.replies, t.front.title, t.front.you, t.make.title, t.make.kinds.map(([name]) => name), t.grid.title, t.private.title, t.pair.title, t.pair.holding, t.get.title, t.missing.title].flat(2).join("");
export const hangul = (text: string) => [...new Set(text.match(/[가-힣]/g))].sort().join("");
