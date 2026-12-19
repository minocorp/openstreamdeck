# OpenStreamDeck

Turn an iPhone or iPad into a deck of buttons for your Mac.

- `apps/desktop`: the Mac menu bar app, written in Rust. It runs each button's action and serves phones over a pinned TLS WebSocket.
- `apps/desktop/editor`: the editor the desktop app opens in your browser, written in React.
- `apps/ios`: the iPhone and iPad app, written in SwiftUI.
- `protocol`: the Protobuf messages between phone and desktop.

Buttons can press a hotkey, open an app, file or URL, type text, send a media key, run a Shortcut or a shell command, or open a folder of more buttons. Profiles can switch with the app in front.

## Build

You need macOS, Xcode and [mise](https://mise.jdx.dev).

```sh
mise install
mise run desktop:bundle
mise run ios:generate
```

The first command installs the tools. `desktop:bundle` builds `apps/desktop/target/OpenStreamDeck.app`, and `ios:generate` creates `apps/ios/OpenStreamDeck.xcodeproj`. Run `mise tasks` to see the rest.

## Pair a phone

Open the app, choose Connect Phone… from its menu bar icon, and scan the code with the iOS app.
