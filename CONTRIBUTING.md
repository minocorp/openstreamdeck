# Contributing

Bug reports, ideas and pull requests are welcome. For a large change, please [open an issue](https://github.com/minocorp/openstreamdeck/issues) first, so that we agree on it before you spend the time. Report a security problem [in private](SECURITY.md).

With a bug in the desktop app, attach `openstreamdeck.log` from `~/Library/Application Support/OpenStreamDeck` on a Mac or `%APPDATA%\OpenStreamDeck` on Windows.

## What is where

- `apps/desktop`: the macOS menu bar and Windows system tray app, written in Rust. It runs each button's action and serves phones over a pinned TLS WebSocket.
- `apps/desktop/editor`: the editor the desktop app shows in its own window, written in React.
- `apps/ios`: the iPhone and iPad app, written in SwiftUI.
- `apps/android`: the Android app, written in Kotlin and Jetpack Compose.
- `apps/site`: the website, a Cloudflare Worker. See [its design](apps/site/DESIGN.md).
- `apps/film`: the promo film. Code draws every frame and makes the sound. See [how to make it](apps/film/README.md).
- `protocol`: the Protobuf messages between phone and desktop.

## Build

Install [mise](https://mise.jdx.dev) (plus Xcode on macOS, MSVC Build Tools and Inno Setup 6 on Windows, and the Android SDK (`ANDROID_HOME`) for Android builds).

```sh
mise install
mise run desktop:bundle   # macOS (.app)
mise run desktop:windows  # Windows (Inno Setup installer)
mise run ios:generate     # iOS (Xcode project)
mise run android:build    # Android (debug APK)
```

The first command installs the tools. `desktop:bundle` builds `apps/desktop/target/OpenStreamDeck.app` for Apple silicon and Intel Macs, signed ad hoc; `desktop:windows` builds `apps/desktop/target/OpenStreamDeck-<version>-x64-setup.exe`; `ios:generate` creates `apps/ios/OpenStreamDeck.xcodeproj`; and `android:build` builds the debug Android APK. Run `mise tasks` to see the rest.

## Test

Run the checks for the part you changed. On a pull request, CI runs those your change can affect.

| Part | Checks |
| --- | --- |
| Desktop app and editor | `mise run desktop:test` |
| iPhone and iPad app | `mise run ios:test`, `mise run ios:build`, `mise run ios:live` |
| Android app | `mise run android:test`, `mise run android:lint`, `mise run android:build`, `mise run android:live` |
| Website | `mise run site:test` |
| Protocol | `mise run protocol:lint`, `mise run protocol:breaking` |
| Workflows | `mise run workflows:lint` |

Phones and computers update at different times, so a protocol change must keep working with older versions.

## Pull requests

- Keep a pull request to one subject, and say how you checked it.
- Write its title as `type(part): description` in lowercase, such as `fix(desktop): keep the editor open`. It becomes the commit message.
- Your contribution is licensed under the [Apache License 2.0](LICENSE), like the rest of the code.

[Releasing](RELEASING.md) describes how a version goes out.
