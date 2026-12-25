# OpenStreamDeck Presets

This folder is the single source of truth for built-in starter decks in both the desktop app (bundled offline, zero network calls) and [openstreamdeck.com/decks](https://openstreamdeck.com/decks).

## Adding a community preset

1. Add `<slug>.json` in this directory and add `"<slug>"` to `index.json`.
2. Use a landscape grid (`columns >= rows`, each between 2 and 8) so phones on a stand do not rotate sideways during auto-switch.
3. Use valid icon names from `apps/desktop/assets/phosphor-fill.json`, `#RRGGBB` colors, and valid hotkeys for both `macos` and `windows`.
4. Avoid `shell` commands or machine-specific local paths.
5. Open a pull request — CI validates every preset automatically.
