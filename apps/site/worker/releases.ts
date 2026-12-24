import { REPOSITORY } from "../src/site";

export const RELEASES = `${REPOSITORY}/releases`;
/** Every tag of the repository in one short answer: what `git fetch` asks first, which has no rate limit like the API's. */
export const REFS = `${REPOSITORY}.git/info/refs?service=git-upload-pack`;

export const FILES: Record<string, { tag: string; file: (version: string) => string }> = {
  mac: { tag: "v", file: (version) => `OpenStreamDeck-${version}.dmg` },
  windows: { tag: "v", file: (version) => `OpenStreamDeck-${version}-x64-setup.exe` },
  "windows-arm": { tag: "v", file: (version) => `OpenStreamDeck-${version}-arm64-setup.exe` },
  android: { tag: "android-v", file: (version) => `OpenStreamDeck-${version}.apk` },
};

/** Where the file is if that version has one, newest version first. */
export function candidates(refs: string, name: string): string[] {
  const wanted = FILES[name];
  if (!wanted) return [];
  const tags = refs.matchAll(new RegExp(`refs/tags/${wanted.tag}(\\d+\\.\\d+\\.\\d+)$`, "gm"));
  const versions = [...tags].map((tag) => tag[1]!).sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  return versions.map((version) => `${RELEASES}/download/${wanted.tag}${version}/${wanted.file(version)}`);
}
