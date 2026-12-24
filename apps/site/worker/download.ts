import { candidates, FILES, REFS, RELEASES } from "./releases";

/** Sends a visitor straight to the newest version's file, or to the releases page if it cannot be found. */
export async function download(name: string): Promise<Response> {
  if (!(name in FILES)) return new Response("Not found", { status: 404 });
  const options = { headers: { "user-agent": "openstreamdeck-site" }, cf: { cacheTtl: 300, cacheEverything: true } };
  try {
    const refs = await fetch(REFS, options);
    for (const url of refs.ok ? candidates(await refs.text(), name) : []) {
      const file = await fetch(url, { ...options, method: "HEAD", redirect: "manual" });
      if (file.status === 302 || file.status === 200) return Response.redirect(url, 302);
      // A tag has no file until its release is out. Anything else means GitHub cannot say.
      if (file.status !== 404) break;
    }
  } catch (error) {
    console.error("Finding the newest release failed", error);
  }
  return Response.redirect(RELEASES, 302);
}
