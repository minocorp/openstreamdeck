import { cloudflare } from "@cloudflare/vite-plugin";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { ICONS } from "./src/icon-names.ts";
import { deck, home, missing } from "./src/markup.ts";
import { SITE } from "./src/site.ts";
import { TEXT } from "./src/text.ts";

// The desktop app's own icon set, cut down to the icons this site draws.
function icons(): Plugin {
  const id = "virtual:icons";
  return {
    name: "icons",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(source) {
      if (source !== `\0${id}`) return;
      const all = JSON.parse(readFileSync(new URL("../desktop/assets/phosphor-fill.json", import.meta.url), "utf8")) as Record<string, string>;
      const picked = Object.fromEntries(
        ICONS.map((name) => {
          const path = all[name];
          if (!path) throw new Error(`No Phosphor icon named ${name}`);
          return [name, path];
        }),
      );
      return `export default ${JSON.stringify(picked)}`;
    },
  };
}

// Pages are written out in full at build time, so they read without JavaScript.
function pages(): Plugin {
  const render: Record<string, () => string> = { en: () => home("en"), ko: () => home("ko"), deck, missing };
  return {
    name: "pages",
    applyToEnvironment: ({ name }) => name === "client",
    generateBundle() {
      const urls = Object.values(TEXT).map(({ path }) => `<url><loc>${SITE}${path}</loc></url>`);
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>\n` });
      this.emitFile({ type: "asset", fileName: "robots.txt", source: `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n` });
    },
    transformIndexHtml: { order: "pre", handler: (html) => html.replace(/<!--page:(\w+)-->/, (_, name: string) => render[name]!()) },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [icons(), pages(), ...(mode === "test" ? [] : [cloudflare()])],
  // Already an ES module, and only loaded when the code is shown.
  optimizeDeps: { exclude: ["qrcode-generator"] },
  environments: { client: { build: { rolldownOptions: { input: ["index.html", "ko/index.html", "deck.html", "404.html"] } } } },
}));
