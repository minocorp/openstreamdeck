import { DurableObject } from "cloudflare:workers";
import { CLOSED, type Closed, type Presence, type Role } from "../src/protocol";

const LIFETIME = 60 * 60 * 1000;
const MAX_MESSAGE = 32 * 1024;
/** Messages a second from one side. Dragging through grid sizes stays well below it. */
const MAX_RATE = 60;

const other = (role: Role): Role => (role === "page" ? "phone" : "page");

function end(socket: WebSocket, code: number, reason: string) {
  try {
    socket.send(JSON.stringify({ type: "closed", code } satisfies Closed));
    socket.close(code, reason);
  } catch {
    // It was already closing.
  }
}

/** Only a deck may go to a phone, and only a press may go to a page. */
function allowed(role: Role, text: string) {
  try {
    const message = JSON.parse(text);
    return role === "page" ? message.type === "deck" : message.type === "press" && Number.isInteger(message.index);
  } catch {
    return false;
  }
}

/** Passes messages between one page and one phone. It keeps nothing, and closes an hour after the page opened it. */
export class Room extends DurableObject<Env> {
  private rates = new WeakMap<WebSocket, { second: number; count: number }>();

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    const role = new URL(request.url).searchParams.get("role") as Role;
    const { 0: client, 1: server } = new WebSocketPair();
    const page = this.find("page");
    if (role === "phone" && !page) {
      server.accept();
      end(server, CLOSED.noPage, "No page has this code open");
      return new Response(null, { status: 101, webSocket: client });
    }
    for (const old of this.ctx.getWebSockets(role)) end(old, CLOSED.replaced, "Opened somewhere else");
    this.ctx.acceptWebSocket(server, [role]);
    if (role === "page" && (await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + LIFETIME);
    const peer = this.find(other(role));
    if (peer) for (const socket of [peer, server]) socket.send(JSON.stringify({ type: "joined" } satisfies Presence));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string" || message.length > MAX_MESSAGE) return end(socket, CLOSED.badMessage, "Message too large");
    const second = Math.floor(Date.now() / 1000);
    const before = this.rates.get(socket);
    const count = before?.second === second ? before.count + 1 : 1;
    this.rates.set(socket, { second, count });
    if (count > MAX_RATE) return end(socket, CLOSED.badMessage, "Too many messages");
    const [role] = this.ctx.getTags(socket) as Role[];
    if (role && allowed(role, message)) this.find(other(role))?.send(message);
  }

  webSocketClose(socket: WebSocket) {
    const [role] = this.ctx.getTags(socket) as Role[];
    if (role && !this.find(role, socket)) this.find(other(role))?.send(JSON.stringify({ type: "left" } satisfies Presence));
  }

  async alarm() {
    for (const socket of this.ctx.getWebSockets()) end(socket, CLOSED.expired, "This code has expired");
    await this.ctx.storage.deleteAll();
  }

  private find(role: Role, except?: WebSocket) {
    return this.ctx.getWebSockets(role).find((socket) => socket !== except && socket.readyState === WebSocket.OPEN);
  }
}
