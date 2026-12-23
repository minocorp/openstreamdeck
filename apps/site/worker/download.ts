import { FILES, newest, RELEASES } from "./releases";

/** Sends a visitor straight to the file, or to the releases page if the file is not there yet. */
export async function download(name: string): Promise<Response> {
  if (!(name in FILES)) return new Response("Not found", { status: 404 });
  const headers = { "user-agent": "openstreamdeck-site" };
  try {
    const feed = await fetch(`${RELEASES}.atom`, { headers, cf: { cacheTtl: 300, cacheEverything: true } });
    const url = feed.ok ? newest(await feed.text(), name) : null;
    if (url) {
      const file = await fetch(url, { method: "HEAD", redirect: "manual", headers, cf: { cacheTtl: 300, cacheEverything: true } });
      if (file.status === 302 || file.status === 200) return Response.redirect(url, 302);
    }
  } catch (error) {
    console.error("Finding the newest release failed", error);
  }
  return Response.redirect(RELEASES, 302);
}
