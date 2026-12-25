import { cloudflare } from "@cloudflare/vite-plugin";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { ICONS } from "./src/icon-names.ts";
import { deck, decksIndex, home, missing, sharedDeck } from "./src/markup.ts";
import { presetToWireDeck, type PresetFile } from "./src/share.ts";
import { SITE } from "./src/site.ts";
import { TEXT } from "./src/text.ts";
import { renderDeckOgPng } from "./worker/og.ts";

function readAllPresets(): PresetFile[] {
  const slugs = JSON.parse(readFileSync(new URL("../../presets/index.json", import.meta.url), "utf8")) as string[];
  return slugs.map(
    (slug) => JSON.parse(readFileSync(new URL(`../../presets/${slug}.json`, import.meta.url), "utf8")) as PresetFile,
  );
}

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

function presetsPlugin(allPresets: PresetFile[]): Plugin {
  const id = "virtual:presets";
  return {
    name: "presets",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(source) {
      if (source !== `\0${id}`) return;
      return `export default ${JSON.stringify(allPresets)}`;
    },
  };
}

const escapeAttr = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

// Pages are written out in full at build time, so they read without JavaScript.
function pages(allPresets: PresetFile[]): Plugin {
  const render: Record<string, () => string> = {
    en: () => home("en"),
    ko: () => home("ko"),
    deck,
    decks: () => decksIndex(allPresets),
    share: sharedDeck,
    missing,
  };
  return {
    name: "pages",
    applyToEnvironment: ({ name }) => name === "client",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        // Emit full Phosphor fill icon dictionary as a lazy asset for /decks, /p, and /deck.
        const phosphorRaw = readFileSync(new URL("../desktop/assets/phosphor-fill.json", import.meta.url), "utf8");
        this.emitFile({ type: "asset", fileName: "phosphor-fill.json", source: phosphorRaw });

        // Generate per-preset static pages (/decks/<slug>) and build-time OG PNGs (/og/decks/<slug>.png).
        const shareEntry = bundle["p.html"];
        const shareHtml = shareEntry && shareEntry.type === "asset" && typeof shareEntry.source === "string" ? shareEntry.source : "";
        for (const preset of allPresets) {
          const wire = presetToWireDeck(preset, "en", "macos");
          const png = renderDeckOgPng(wire);
          this.emitFile({ type: "asset", fileName: `og/decks/${preset.slug}.png`, source: png });

          if (shareHtml) {
            const pageTitle = `${preset.name.en} Deck — OpenStreamDeck`;
            const ogImage = `${SITE}/og/decks/${preset.slug}.png`;
            const detailHtml = shareHtml
              .replace(/<title>.*?<\/title>/, `<title>${escapeAttr(pageTitle)}</title>`)
              .replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${escapeAttr(preset.summary.en)}" /><link rel="canonical" href="${SITE}/decks/${preset.slug}" />`)
              .replace(/<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${escapeAttr(pageTitle)}" />`)
              .replace(/<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${escapeAttr(preset.summary.en)}" />`)
              .replace(/<meta property="og:image" content="[^"]*"\s*\/?>/, `<meta property="og:image" content="${ogImage}" />`)
              .replace('data-mode="share"', `data-mode="preset" data-slug="${escapeAttr(preset.slug)}"`);
            this.emitFile({ type: "asset", fileName: `decks/${preset.slug}/index.html`, source: detailHtml });
          }
        }

        const urls = [
          ...Object.values(TEXT).map(({ path }) => `<url><loc>${SITE}${path}</loc></url>`),
          `<url><loc>${SITE}/decks</loc></url>`,
          ...allPresets.map((preset) => `<url><loc>${SITE}/decks/${preset.slug}</loc></url>`),
        ];
        this.emitFile({ type: "asset", fileName: "sitemap.xml", source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>\n` });
        this.emitFile({ type: "asset", fileName: "robots.txt", source: `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n` });
      },
    },
    transformIndexHtml: { order: "pre", handler: (html) => html.replace(/<!--page:(\w+)-->/, (_, name: string) => render[name]!()) },
  };
}

export default defineConfig(({ mode }) => {
  const allPresets = readAllPresets();
  return {
    plugins: [icons(), presetsPlugin(allPresets), pages(allPresets), ...(mode === "test" ? [] : [cloudflare()])],
    // Already an ES module, and only loaded when the code is shown.
    optimizeDeps: { exclude: ["qrcode-generator"] },
    environments: { client: { build: { rolldownOptions: { input: ["index.html", "ko/index.html", "deck.html", "decks.html", "p.html", "404.html"] } } } },
  };
});
