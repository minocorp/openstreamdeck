export const RELEASES = "https://github.com/minocorp/openstreamdeck/releases";

export const FILES: Record<string, { tag: RegExp; file: (version: string) => string }> = {
  mac: { tag: /\/(v([\d.]+))</, file: (version) => `OpenStreamDeck-${version}.dmg` },
  windows: { tag: /\/(v([\d.]+))</, file: (version) => `OpenStreamDeck-${version}-x64-setup.exe` },
  "windows-arm": { tag: /\/(v([\d.]+))</, file: (version) => `OpenStreamDeck-${version}-arm64-setup.exe` },
  android: { tag: /\/(android-v([\d.]+))</, file: (version) => `OpenStreamDeck-${version}.apk` },
};

/** The newest release's file, from the feed GitHub publishes newest first. */
export function newest(feed: string, name: string): string | null {
  const wanted = FILES[name];
  const found = wanted && feed.match(wanted.tag);
  return found ? `${RELEASES}/download/${found[1]}/${wanted.file(found[2]!)}` : null;
}
