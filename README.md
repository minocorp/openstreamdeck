# OpenStreamDeck

Turn an iPhone, iPad, or Android device into a deck of buttons for your Mac or Windows PC.

Try it at [openstreamdeck.minocorp.io](https://openstreamdeck.minocorp.io), or download the desktop app from the [latest release](https://github.com/minocorp/openstreamdeck/releases/latest). It updates itself.

The apps collect no data. See the [privacy policy](PRIVACY.md).

- `apps/desktop`: the macOS menu bar and Windows system tray app, written in Rust. It runs each button's action and serves phones over a pinned TLS WebSocket.
- `apps/desktop/editor`: the editor the desktop app opens in your browser, written in React.
- `apps/ios`: the iPhone and iPad app, written in SwiftUI.
- `apps/android`: the Android app, written in Kotlin and Jetpack Compose.
- `apps/site`: the website, a Cloudflare Worker. See [its design](apps/site/DESIGN.md).
- `apps/film`: the promo film. Code draws every frame and makes the sound. See [how to make it](apps/film/README.md).
- `protocol`: the Protobuf messages between phone and desktop.

Buttons can press a hotkey, open an app, file or URL, type text, send a media key, run a Shortcut (on Mac) or a shell command, or open a folder of more buttons. Profiles can switch with the app in front.

Every page shares one grid of 2 to 8 keys a side, and an iPhone turns to fit its shape. App icons, and photos if you like, cover the whole key. Phones on an older version get the first 5 × 3 keys until they update.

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

## Release the desktop apps

1. In a pull request, raise `version` in `apps/desktop/Cargo.toml`.
2. Once it is merged, tag `main` with that version and push the tag:

   ```sh
   git tag -a v0.2.0 -m "OpenStreamDeck 0.2.0" && git push origin v0.2.0
   ```

The `Release` workflow then builds and signs the macOS disk image (Developer ID + notarization + Sparkle `appcast.xml`) and the Windows installers (`x64` and `arm64` Inno Setup installers + Ed25519-signed `windows-update.json`), and publishes them together on the GitHub release. Installed apps find updates at `releases/latest/download/appcast.xml` (macOS) and `releases/latest/download/windows-update.json` (Windows). Running the workflow by hand from `main` is a dry run that keeps the installers and update feeds as a workflow artifact.

Its secrets live in the repository's `release` environment, which only `main`, `v*`, `ios-v*` and `android-v*` tags can use: `APPLE_CERTIFICATE` and `APPLE_CERTIFICATE_PASSWORD` (the Developer ID Application certificate as a base64 `.p12`), `APPLE_API_KEY`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` (an App Store Connect key with Developer access, for notarization and TestFlight uploads), `SPARKLE_PRIVATE_KEY` (the EdDSA private key whose public half is embedded in `apps/desktop/macos/Info.plist` and `apps/desktop/src/updater/windows.rs`), and optionally `WINDOWS_CERTIFICATE` and `WINDOWS_CERTIFICATE_PASSWORD` (a base64 `.pfx` Authenticode code-signing certificate for Windows, or Azure Artifact Signing when configured).

## Release the iOS app

1. In a pull request, raise `MARKETING_VERSION` in `apps/ios/project.yml`.
2. Once it is merged, tag `main` with that version and push the tag:

   ```sh
   git tag -a ios-v0.2.0 -m "OpenStreamDeck for iOS 0.2.0" && git push origin ios-v0.2.0
   ```

The `TestFlight` workflow then archives the app, signs it with the Apple Distribution certificate and the App Store profile, and uploads it to TestFlight. Each upload gets a build number from the time. Running the workflow by hand from `main` uploads a build of `main`. Submitting a build for App Store review happens in App Store Connect.

It uses the same App Store Connect key, plus `IOS_DISTRIBUTION_CERTIFICATE` and `IOS_DISTRIBUTION_CERTIFICATE_PASSWORD` (the Apple Distribution certificate as a base64 `.p12`) and `IOS_PROVISIONING_PROFILE` (the base64 App Store profile named `ai.minocorp.openstreamdeck.app App Store`, which Release builds sign with). Both expire on 2027-12-20; renew them together.

## Release the Android app

1. In a pull request, raise `versionName` in `apps/android/app/build.gradle.kts`.
2. Once it is merged, tag `main` with that version and push the tag:

   ```sh
   git tag -a android-v0.2.0 -m "OpenStreamDeck for Android 0.2.0" && git push origin android-v0.2.0
   ```

The `Android Release` workflow then builds and signs the release APK and publishes it on GitHub Releases (without replacing `releases/latest`, which the Mac appcast uses). Running the workflow by hand from `main` is a dry run that keeps the signed APK as a workflow artifact.

Its secrets live in the `release` environment: `ANDROID_KEYSTORE` (base64 keystore file), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`.

## Pair a phone

Open the app, choose Connect Phone… from its menu bar icon, and scan the code with the iOS or Android app.

## License

[Apache License 2.0](LICENSE). Copyright 2026 Mino. The license covers the code, not the OpenStreamDeck name and icon.
