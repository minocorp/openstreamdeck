# OpenStreamDeck website

## Concept: this page is the computer

A visitor uses the product instead of reading about it. The deck on the screen controls the page, and a phone that scans the code becomes that deck. There are no videos, and the one screenshot is the desktop editor, which a browser cannot stand in for.

| Scene | What it says | What a visitor can do |
| --- | --- | --- |
| First screen | A phone gets keys | Press 15 keys. The keyboard rows from Q, A and Z are the same deck |
| App in front | The profile follows the app | Run a drum machine, an editor and a call with their own keys |
| Make a key | What a key can do | Edit a key and see the phone change |
| Grid | 2 to 8 keys a side | Drag a size; the phone turns or becomes a tablet |
| Privacy | It talks to your computer only | Watch a press reach the laptop |
| Real phone | Try it with nothing to install | Pair a phone by its camera |
| Download | One for each half | Press a key to download |

## Rules

- **Color**: the page takes the color of the key that was pressed, spreading from that key. It is the one bold effect. The colors are the editor's eight swatches and the icon's blue. White text has at least 4.5:1 contrast on each, and is always opaque.
- **Type**: headings use Anybody, whose letters are rounded squares like keys. Its width axis lets the headline keep time with the music. Korean headings use Gasoek One, cut down to the characters in use. Text and key names use the system font, as the apps do.
- **Keys** follow `KeyFace` in the desktop editor: shape, color, status marks, and the press (60 ms down, spring back). Only the cap moves. The button keeps its place, because a browser can lose a click on a 3D element that shrinks under the pointer.
- **Motion** starts at its cause and eases out. Nothing fades in on scroll. With reduced motion the color fades instead of spreading and the phone moves without gliding.
- **Sound** starts with the first press. The music is code, so there is nothing to license.
- **Upright phones** get no drawing of a phone. The deck docks at the bottom, since the visitor is already holding one.

## How it is built

- `src/text.ts` holds every word in English and Korean. `src/markup.ts` writes the pages at build time, so they read without JavaScript.
- `src/stage.ts` places the phone and picks its profile and color for each scene. It draws frames only while something moves.
- `src/effects.ts` and `src/apps.ts` are what keys do. `src/profiles.ts` lists the keys.
- `worker/` serves the files, sends `/download/<system>` to the newest release that has the file, and relays presses between a page and its phone. A room holds one page and one phone, stores no messages, and closes after an hour.

## Working on it

```sh
mise run site:dev            # this computer only
mise run site:dev -- --host  # also phones on this network, to try pairing
mise run site:test
```

- After changing a Korean heading, run `pnpm font`. A test fails if a character is missing.
- `public/og.png` and `public/og-ko.png` are the first screen at 1200 × 630, without its header and lead text.

## Going live

A merge to `main` that touches `apps/site` or the desktop app's icons deploys it (`.github/workflows/site.yml`) as the Worker `mino-openstreamdeck-site`. `minocorp/infra` makes the deploy token, which this repository has as the secret `CLOUDFLARE_WORKERS_TOKEN`, and connects `openstreamdeck.com` to the Worker.
