import { afterAll, beforeAll, expect, test } from "vitest";
import { preview, type PreviewServer } from "vite";
import { CLOSED } from "../src/protocol.ts";

// Runs against the built site in the Workers runtime, so `pnpm build` has to come first.
let server: PreviewServer;
let site: string;
beforeAll(async () => {
  server = await preview({ mode: "production", logLevel: "error", preview: { port: 0 } });
  site = server.resolvedUrls!.local[0]!.replace(/\/$/, "");
}, 30_000);
afterAll(() => server?.close());

const room = (digit: string) => digit.repeat(32);
function join(name: string, role: string, origin = site) {
  const socket = new WebSocket(`${site.replace("http", "ws")}/relay/${name}?role=${role}`, { headers: { origin } } as never);
  const queue: string[] = [];
  let wake = () => {};
  socket.onmessage = ({ data }) => (queue.push(String(data)), wake());
  const closed = new Promise<number>((resolve) => (socket.onclose = ({ code }) => resolve(code)));
  const next = async () => {
    while (!queue.length) await new Promise<void>((resolve) => (wake = resolve));
    return JSON.parse(queue.shift()!);
  };
  return { socket, closed, next, open: new Promise((resolve) => (socket.onopen = resolve)) };
}

test("passes presses and decks between a page and a phone", async () => {
  const page = join(room("a"), "page");
  await page.open;
  const phone = join(room("a"), "phone");
  expect(await page.next()).toEqual({ type: "joined" });
  expect(await phone.next()).toEqual({ type: "joined" });
  phone.socket.send('{"type":"press","index":3}');
  expect(await page.next()).toEqual({ type: "press", index: 3 });
  page.socket.send('{"type":"deck"}');
  expect(await phone.next()).toEqual({ type: "deck" });
  for (const bad of ['{"type":"closed","code":4410}', '{"type":"press","index":"map"}', "null", "{"]) phone.socket.send(bad);
  phone.socket.close();
  expect(await page.next(), "nothing else gets through").toEqual({ type: "left" });
  page.socket.close();
});

test("turns a phone away when no page shows the code", async () => {
  expect(await join(room("b"), "phone").next()).toEqual({ type: "closed", code: CLOSED.noPage });
});

test("a second phone takes the first one's place", async () => {
  const page = join(room("c"), "page");
  await page.open;
  const first = join(room("c"), "phone");
  expect(await first.next()).toEqual({ type: "joined" });
  const second = join(room("c"), "phone");
  await second.open;
  expect(await first.next()).toEqual({ type: "closed", code: CLOSED.replaced });
  second.socket.close();
  page.socket.close();
});

test("closes on a message that is too large", async () => {
  const page = join(room("d"), "page");
  await page.open;
  page.socket.send("x".repeat(33 * 1024));
  expect(await page.next()).toEqual({ type: "closed", code: CLOSED.badMessage });
});

test("closes on a flood of messages", async () => {
  const page = join(room("f"), "page");
  await page.open;
  for (let i = 0; i < 130; i++) page.socket.send('{"type":"deck"}');
  expect(await page.next()).toEqual({ type: "closed", code: CLOSED.badMessage });
});

test("refuses other sites and bad room names", async () => {
  expect((await fetch(`${site}/relay/short?role=page`)).status).toBe(400);
  expect((await fetch(`${site}/relay/${room("e")}?role=page`)).status).toBe(426);
  expect(await join(room("e"), "page", "https://example.com").closed).toBe(1006);
});

test("serves the pages with their headers", async () => {
  const home = await fetch(`${site}/`);
  expect(home.headers.get("content-security-policy")).toContain("default-src 'self'");
  expect(await home.text()).toContain("<h1");
  expect(await (await fetch(`${site}/ko`)).text()).toContain('<html lang="ko">');
  expect((await fetch(`${site}/nothing`)).status).toBe(404);
  expect((await fetch(`${site}/download/nothing`)).status).toBe(404);
});
