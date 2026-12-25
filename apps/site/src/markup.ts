import { COLOR, INK } from "./colors.ts";
import type { PresetFile } from "./share.ts";
import { APP_STORE, REPOSITORY, SITE } from "./site.ts";
import { TEXT, type Locale } from "./text.ts";

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const bar = (title: string) => `<div class="bar"><i></i><i></i><i></i><span>${title}</span></div>`;

const head = (locale: Locale, title: string, more = "") => `<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escape(title)}</title>
<meta name="theme-color" content="${INK}" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="preload" href="/node_modules/@fontsource-variable/anybody/files/anybody-latin-wdth-normal.woff2" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="/src/style.css" />
${locale === "ko" ? '<link rel="preload" href="/src/fonts/gasoek-one-ko.woff2" as="font" type="font/woff2" crossorigin />' : ""}${more}`;

// Without JavaScript the page is its words and links. Everything that needs a press goes.
const WITHOUT_SCRIPT = "#phone,.desk,#maker,#picker,#size,#pair,.wire,.laptop{display:none!important}#front{height:auto!important}.stage{position:static!important;height:auto!important;padding-bottom:60px!important}section,#top{min-height:0!important}.kind span{display:block!important}#ground{background:#1e6ef4!important}";

export function home(locale: Locale): string {
  const t = TEXT[locale];
  const url = SITE + t.path;
  const image = `${SITE}/og${locale === "en" ? "" : `-${locale}`}.png`;
  const kinds = t.make.kinds
    .map(([name, detail], index) => `<li><button type="button" class="kind" aria-expanded="false" data-kind="${index}"><b>${name}</b><span>${detail}</span></button><div class="fold"></div></li>`)
    .join("");
  const swatches = Object.entries(COLOR)
    .map(([name, hex]) => `<label style="--swatch:${hex}"><input type="radio" name="color" value="${hex}" aria-label="${t.color[name as keyof typeof COLOR]}" /></label>`)
    .join("");
  const link = (name: string, href: string, detail: string, os: string) => `<li data-for="${os}"><a href="${href}"><b>${name}</b><span>${detail}</span></a></li>`;

  return `<head>
${head(
  locale,
  t.title,
  `
<meta name="description" content="${escape(t.description)}" />
<link rel="canonical" href="${url}" />
<link rel="alternate" hreflang="en" href="${SITE}/" />
<link rel="alternate" hreflang="ko" href="${SITE}/ko" />
<link rel="alternate" hreflang="x-default" href="${SITE}/" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${escape(t.title)}" />
<meta property="og:description" content="${escape(t.description)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${image}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="apple-itunes-app" content="app-id=${APP_STORE.split("/id")[1]}" />
<noscript><style>${WITHOUT_SCRIPT}</style></noscript>
<script type="module" src="/src/main.ts"></script>`,
)}
</head>
<body>
<div id="ground" aria-hidden="true"></div>
<a class="skip" href="#phone">${t.skip}</a>
<header>
  <a class="brand" href="#top" aria-label="OpenStreamDeck"><img src="/favicon.svg" alt="" width="32" height="32" /><span>OpenStreamDeck</span></a>
  <nav aria-label="${t.main}">
    <a href="/decks">${locale === "ko" ? "프리셋" : "Decks"}</a>
    <a href="${t.other.path}" lang="${t.other.lang}" hreflang="${t.other.lang}">${t.other.label}</a>
    <a href="${REPOSITORY}">GitHub</a>
    <a class="cta" href="#download">${t.download}</a>
  </nav>
</header>
<main>
  <section id="top" data-scene="hero" tabindex="-1">
    <h1 aria-label="${escape(t.hero.title.join(" "))}">${t.hero.title.map((line) => `<span class="line" aria-hidden="true">${line}</span>`).join("")}</h1>
    <p class="lead">${t.hero.lead}</p>
  </section>

  <section id="front" data-scene="front" tabindex="-1">
    <div class="stage">
      <div class="copy"><h2>${t.front.title}</h2><p>${t.front.lead}</p></div>
      <div class="desk">
        <article class="window music" data-app="music" aria-label="${t.front.music}">${bar(t.front.music)}<div class="body"><h3 id="song"></h3><p id="song-state">${t.front.paused}</p><div id="pads" role="group" aria-label="${t.front.pads}"></div></div></article>
        <article class="window code" data-app="code" aria-label="${t.front.code}">${bar(t.front.code)}<pre class="body" id="code"></pre><p class="strip" id="code-state">${t.front.clean}</p></article>
        <article class="window call" data-app="call" aria-label="${t.front.call}">${bar(t.front.call)}<div class="body" id="call"></div><p class="strip" id="call-state"></p></article>
      </div>
    </div>
  </section>

  <section id="make" data-scene="make" tabindex="-1">
    <div class="copy">
      <h2>${t.make.title}</h2>
      <p>${t.make.lead}</p>
      <ul class="kinds">${kinds}</ul>
      <form id="maker">
        <label class="field"><span>${t.make.name}</span><input id="key-name" name="title" maxlength="14" autocomplete="off" spellcheck="false" enterkeyhint="done" /></label>
        <fieldset class="swatches"><legend>${t.make.color}</legend><label style="--swatch:#1f1f1f"><input type="radio" name="color" value="" aria-label="${t.make.none}" /></label>${swatches}</fieldset>
        <fieldset class="icons" id="maker-icons"><legend>${t.make.icon}</legend></fieldset>
      </form>
    </div>
  </section>

  <section id="grid" data-scene="grid" tabindex="-1">
    <div class="copy">
      <h2>${t.grid.title}</h2>
      <p>${t.grid.lead}</p>
      <div class="picker" id="picker" tabindex="0" role="group" aria-label="${t.grid.label}"></div>
      <output id="size" for="picker">5 × 3</output>
    </div>
  </section>

  <section id="private" data-scene="private" tabindex="-1">
    <div class="copy"><h2>${t.private.title}</h2><p>${t.private.lead}</p></div>
    <div class="wire" aria-hidden="true"><i></i></div>
    <div class="laptop" aria-hidden="true"><div class="screen"><span></span></div><div class="base"></div></div>
  </section>

  <section id="pair" data-scene="pair" tabindex="-1">
    <div class="copy">
      <h2 class="desktop-only">${t.pair.title}</h2><h2 class="phone-only">${t.pair.holding}</h2>
      <p class="desktop-only">${t.pair.lead}</p><p class="phone-only">${t.pair.holdingLead}</p>
      <p class="fine desktop-only">${t.pair.fine}</p>
      <button type="button" class="cta send phone-only" id="send" hidden>${t.pair.send}</button>
      <p class="note" id="pair-note" role="status"></p>
    </div>
    <div class="card" id="card"></div>
  </section>

  <section id="download" data-scene="download" tabindex="-1">
    <div class="copy">
      <h2>${t.get.title}</h2>
      <p>${t.get.lead}</p>
      <div class="halves">
        <div><h3>${t.get.computer}</h3><ul>${link("Mac", "/download/mac", t.get.mac, "mac")}${link("Windows", "/download/windows", t.get.windows, "windows")}<li class="small"><a href="/download/windows-arm">${t.get.windowsArm}</a></li></ul></div>
        <div><h3>${t.get.phone}</h3><ul>${link("iPhone", APP_STORE, t.get.ios, "ios")}${link("Android", "/download/android", t.get.android, "android")}</ul></div>
      </div>
    </div>
    <footer>
      <p><span>${t.footer.by} <a href="https://minocorp.io">Mino</a></span><a href="/decks">${locale === "ko" ? "프리셋" : "Decks"}</a><a href="${REPOSITORY}">GitHub</a><a href="${REPOSITORY}/blob/main/PRIVACY.md">${t.footer.privacy}</a><a href="${REPOSITORY}/issues">${t.footer.support}</a><a href="${t.other.path}" lang="${t.other.lang}" hreflang="${t.other.lang}">${t.other.label}</a></p>
      <p>${t.footer.note}</p>
    </footer>
  </section>
</main>
<p id="said" role="status"></p>
<div id="floating"></div>
<div id="phone" role="region" aria-label="${t.deck}" tabindex="-1"><div class="slab"><div class="glass"><div class="deck"></div></div></div></div>
</body>`;
}

/** What a phone opens after it scans the code. It takes its language from the phone. */
export const deck = () => `<head>
${head("en", TEXT.en.remote.title, '\n<meta name="robots" content="noindex" />\n<script type="module" src="/src/remote.ts"></script>')}
</head>
<body class="remote"><main><h1 class="hidden">OpenStreamDeck</h1><div class="deck"></div><p id="state" role="status">${TEXT.en.remote.connecting}</p><a id="get" href="/#download">${TEXT.en.remote.get}</a></main></body>`;

export const missing = () => {
  const { missing: t } = TEXT.en;
  return `<head>
${head("en", t.title, '\n<meta name="robots" content="noindex" />')}
</head>
<body class="missing"><main><div class="deck" aria-hidden="true">${'<span class="key empty"></span>'.repeat(15)}</div><h1>${t.title}</h1><p>${t.lead}</p><a class="cta" href="/">${t.home}</a></main></body>`;
};

const decksHeader = `<header>
  <a class="brand" href="/" aria-label="OpenStreamDeck"><img src="/favicon.svg" alt="" width="32" height="32" /><span>OpenStreamDeck</span></a>
  <nav aria-label="Main">
    <a href="/decks">Decks</a>
    <a href="${REPOSITORY}">GitHub</a>
    <a class="cta" href="/#download">Download</a>
  </nav>
</header>`;

const decksFooter = `<footer class="decks-footer">
  <span>Made by <a href="https://minocorp.io">Mino</a> · <a href="${REPOSITORY}/tree/main/presets">Submit a deck on GitHub</a></span>
  <span><a href="${REPOSITORY}/blob/main/PRIVACY.md">Privacy</a> · Not affiliated with Elgato or Corsair.</span>
</footer>`;

function miniDeckHtml(preset: PresetFile): string {
  const { columns, rows } = preset.grid;
  const bySlot = new Map(preset.keys.map((k) => [k.slot, k]));
  const cells = Array.from({ length: columns * rows }, (_, slot) => {
    const key = bySlot.get(slot);
    if (!key) return `<span class="mini-key empty"></span>`;
    const color = key.color && /^#[0-9A-Fa-f]{6}$/.test(key.color) ? key.color : "#1F1F1F";
    return `<span class="mini-key" style="--k:${color}"></span>`;
  }).join("");
  return `<div class="mini-slab" aria-hidden="true"><div class="mini-keys" style="grid-template-columns:repeat(${columns},minmax(0,1fr))">${cells}</div></div>`;
}

export function decksIndex(presets: PresetFile[]): string {
  const title = "Starter Decks — OpenStreamDeck";
  const description = "Free starter decks for Cursor, VS Code, Figma, Zoom, Slack, Discord, and browsers. Try any deck on your phone before installing.";
  const cards = presets
    .map(
      (preset) => `<a class="deck-card" href="/decks/${escape(preset.slug)}">
        ${miniDeckHtml(preset)}
        <div class="deck-card-head">
          <h2>${escape(preset.name.en)}</h2>
          <span>${preset.grid.columns} × ${preset.grid.rows}</span>
        </div>
        <p>${escape(preset.summary.en)}</p>
      </a>`,
    )
    .join("");
  return `<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}" />
<meta name="theme-color" content="${INK}" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="canonical" href="${SITE}/decks" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${escape(title)}" />
<meta property="og:description" content="${escape(description)}" />
<meta property="og:url" content="${SITE}/decks" />
<meta property="og:image" content="${SITE}/og.png" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="stylesheet" href="/src/decks.css" />
</head>
<body class="decks-page">
${decksHeader}
<main class="decks-shell">
  <div class="decks-hero">
    <h1>Starter Decks</h1>
    <p>Pick a deck, try it live on your phone with nothing to install, and open it in OpenStreamDeck in one click.</p>
  </div>
  <div class="deck-grid">${cards}</div>
  ${decksFooter}
</main>
</body>`;
}

export function sharedDeck(): string {
  const title = "Shared Deck — OpenStreamDeck";
  const description = "Preview and try this shared OpenStreamDeck layout on your phone, then open it in one click.";
  return `<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}" />
<meta name="theme-color" content="${INK}" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${escape(title)}" />
<meta property="og:description" content="${escape(description)}" />
<meta property="og:image" content="${SITE}/og.png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="stylesheet" href="/src/decks.css" />
<script type="module" src="/src/viewer.ts"></script>
</head>
<body class="decks-page">
${decksHeader}
<main class="decks-shell">
  <div id="viewer-root" data-mode="share"></div>
  ${decksFooter}
</main>
</body>`;
}
