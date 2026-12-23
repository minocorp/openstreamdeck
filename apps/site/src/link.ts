import { type Closed, CLOSED, type Presence, type Role } from "./protocol";

const RETRY = [500, 1000, 2000, 4000, 8000];
const FINAL = new Set<number>(Object.values(CLOSED));
const isClosed = (message: unknown): message is Closed => (message as Closed).type === "closed";

/** One end of the relay between this page and a phone. It reconnects by itself until the relay says the room is over. */
export function connect<In, Out>(room: string, role: Role, on: { message: (message: In | Presence) => void; end: (code: number) => void; drop: () => void }) {
  let socket: WebSocket | undefined;
  let attempt = 0;
  let over = false;
  let met = false;
  let retry = 0;
  let silence = 0;

  const open = () => {
    const current = new WebSocket(`${location.origin.replace("http", "ws")}/relay/${room}?role=${role}`);
    socket = current;
    current.onmessage = ({ data }) => {
      clearTimeout(silence);
      const message = data === "pong" ? null : (JSON.parse(data) as In | Presence | Closed);
      if (message && isClosed(message)) return stop(message.code);
      attempt = 0;
      if (!message) return;
      met = true;
      on.message(message);
    };
    current.onclose = ({ code }) => stop(code);
  };
  const leave = () => {
    clearTimeout(silence);
    clearTimeout(retry);
    if (!socket) return;
    socket.onmessage = socket.onclose = null;
    socket.close();
    socket = undefined;
  };
  const stop = (code: number) => {
    // When the relay restarts, a phone can be back before its page is. It waits instead of giving up.
    if (!FINAL.has(code) || (code === CLOSED.noPage && met)) return lost(code);
    over = true;
    leave();
    on.end(code);
  };
  const lost = (code: number) => {
    leave();
    if (attempt >= RETRY.length) return on.end(code);
    on.drop();
    retry = window.setTimeout(open, RETRY[attempt++]);
  };
  /** Asks for a sign of life. A connection can look open long after the network or a locked phone ended it. */
  const check = (ms: number) => {
    if (socket?.readyState !== WebSocket.OPEN) return;
    socket.send("ping");
    clearTimeout(silence);
    silence = window.setTimeout(() => lost(1006), ms);
  };
  const beat = setInterval(() => check(10_000), 30_000);
  const wake = () => {
    if (document.visibilityState !== "visible" || over) return;
    if (socket) return check(2000);
    attempt = 0;
    clearTimeout(retry);
    open();
  };
  document.addEventListener("visibilitychange", wake);
  addEventListener("pageshow", wake);
  open();

  return {
    send(message: Out) {
      if (socket?.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    close() {
      over = true;
      leave();
      clearInterval(beat);
      document.removeEventListener("visibilitychange", wake);
      removeEventListener("pageshow", wake);
    },
  };
}

/** 128 random bits. `crypto.randomUUID` needs HTTPS, which a preview on the local network does not have. */
export const newRoom = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
