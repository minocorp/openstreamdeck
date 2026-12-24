# Releasing

Each app has its own version and its own tag.

## Desktop apps

1. In a pull request, raise `version` in `apps/desktop/Cargo.toml`.
2. Once it is merged, tag `main` with that version and push the tag:

   ```sh
   git tag -a v0.2.0 -m "OpenStreamDeck 0.2.0" && git push origin v0.2.0
   ```

The `Release` workflow then builds the macOS disk image (Developer ID, the app and the image both notarized) with its Sparkle `appcast.xml`, and the Windows installers for `x64` and `arm64` with `windows-update.json`, and publishes them together on the GitHub release. Installed apps find updates at `releases/latest/download/appcast.xml` (macOS) and `releases/latest/download/windows-update.json` (Windows). Running the workflow by hand from `main` is a dry run that keeps the installers and update feeds as a workflow artifact.

Both update feeds are signed with one EdDSA key, and the apps check it against `SUPublicEDKey` in `apps/desktop/macos/Info.plist`, which the Windows build reads too. The Windows installers carry no Authenticode signature, so Windows SmartScreen warns about a downloaded one.

The workflow's secrets live in the repository's `release` environment, which only `main`, `v*`, `ios-v*` and `android-v*` tags can use: `APPLE_CERTIFICATE` and `APPLE_CERTIFICATE_PASSWORD` (the Developer ID Application certificate as a base64 `.p12`), `APPLE_API_KEY`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` (an App Store Connect key with Developer access, for notarization and TestFlight uploads), and `SPARKLE_PRIVATE_KEY` (the private half of the EdDSA key).

## iOS app

1. In a pull request, raise `MARKETING_VERSION` in `apps/ios/project.yml`.
2. Once it is merged, tag `main` with that version and push the tag:

   ```sh
   git tag -a ios-v0.2.0 -m "OpenStreamDeck for iOS 0.2.0" && git push origin ios-v0.2.0
   ```

The `TestFlight` workflow then archives the app, signs it with the Apple Distribution certificate and the App Store profile, and uploads it to TestFlight. Each upload gets a build number from the time. Running the workflow by hand from `main` uploads a build of `main`. Submitting a build for App Store review happens in App Store Connect.

It uses the same App Store Connect key, plus `IOS_DISTRIBUTION_CERTIFICATE` and `IOS_DISTRIBUTION_CERTIFICATE_PASSWORD` (the Apple Distribution certificate as a base64 `.p12`) and `IOS_PROVISIONING_PROFILE` (the base64 App Store profile named `ai.minocorp.openstreamdeck.app App Store`, which Release builds sign with). Both expire on 2027-12-20; renew them together.

## Android app

1. In a pull request, raise `versionName` in `apps/android/app/build.gradle.kts`.
2. Once it is merged, tag `main` with that version and push the tag:

   ```sh
   git tag -a android-v0.2.0 -m "OpenStreamDeck for Android 0.2.0" && git push origin android-v0.2.0
   ```

The `Android Release` workflow then builds and signs the release APK and publishes it on GitHub Releases (without replacing `releases/latest`, which the Mac appcast uses). Running the workflow by hand from `main` is a dry run that keeps the signed APK as a workflow artifact. Every run also keeps the app bundle to upload to Google Play, as the artifact that ends in `-play`.

Its secrets live in the `release` environment: `ANDROID_KEYSTORE` (base64 keystore file), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`.
