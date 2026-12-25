import { countWireKeys, decodeWireDeck } from "../src/share.ts";
import { download } from "./download.ts";
import { renderDeckOgPng } from "./og.ts";

export { Room } from "./room.ts";

const escapeAttr = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

// The type is written out because the config infers `Env` from this module.
const site: ExportedHandler<Env> = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const [, area, name = ""] = url.pathname.split("/");

    if (area === "p" && name === "") {
      return serveSharedPage(request, url, env);
    }
    if (area === "og" && name === "p") {
      return serveDynamicOg(request, url, env);
    }

    if (area !== "download" && area !== "relay") return env.ASSETS.fetch(request);

    const { success } = await env.LIMIT.limit({ key: `${area}:${request.headers.get("cf-connecting-ip") ?? ""}` });
    if (!success) return new Response("Too many requests", { status: 429 });
    if (area === "download") return download(name);

    const role = url.searchParams.get("role");
    if (!/^[0-9a-f]{32}$/.test(name) || (role !== "page" && role !== "phone")) return new Response("Bad room", { status: 400 });
    if (request.headers.get("upgrade") !== "websocket") return new Response("WebSocket only", { status: 426 });
    if (request.headers.get("origin") !== url.origin) return new Response("Wrong origin", { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(name)).fetch(request);
  },
};
export default site;

async function serveSharedPage(request: Request, url: URL, env: Env): Promise<Response> {
  const asset = await env.ASSETS.fetch(new Request(new URL("/p", url.origin), request));
  const raw = url.searchParams.get("d");
  if (!raw || raw.length > 4096) return asset;
  const deck = decodeWireDeck(raw);
  if (!deck) return asset;

  const title = `${deck.n} — OpenStreamDeck`;
  const keys = countWireKeys(deck);
  const desc = `${deck.g[0]} × ${deck.g[1]} deck with ${keys} keys. Try it on your phone or open in OpenStreamDeck.`;
  const ogUrl = `${url.origin}/og/p?d=${encodeURIComponent(raw)}`;
  const html = (await asset.text())
    .replace(/<title>.*?<\/title>/, `<title>${escapeAttr(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${escapeAttr(desc)}" />`)
    .replace(/<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${escapeAttr(title)}" />`)
    .replace(/<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${escapeAttr(desc)}" />`)
    .replace(/<meta property="og:image" content="[^"]*"\s*\/?>/, `<meta property="og:image" content="${escapeAttr(ogUrl)}" />`);

  const headers = new Headers(asset.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  return new Response(html, { status: asset.status, headers });
}

async function serveDynamicOg(request: Request, url: URL, env: Env): Promise<Response> {
  const { success } = await env.LIMIT.limit({ key: `og:${request.headers.get("cf-connecting-ip") ?? ""}` });
  if (!success) return new Response("Too many requests", { status: 429 });

  const raw = url.searchParams.get("d");
  if (!raw || raw.length > 4096) {
    return env.ASSETS.fetch(new Request(new URL("/og.png", url.origin)));
  }
  const deck = decodeWireDeck(raw);
  if (!deck) {
    return env.ASSETS.fetch(new Request(new URL("/og.png", url.origin)));
  }

  const png = renderDeckOgPng(deck);
  return new Response(png as BodyInit, {
    status: 200,
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=86400",
      "x-content-type-options": "nosniff",
    },
  });
}
