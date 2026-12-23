import { download } from "./download";

export { Room } from "./room";

// The type is written out because the config infers `Env` from this module.
const site: ExportedHandler<Env> = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const [, area, name = ""] = url.pathname.split("/");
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
