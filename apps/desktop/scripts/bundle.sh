#!/bin/sh
# Builds target/OpenStreamDeck.app for Apple silicon and Intel Macs, with Sparkle inside.
# With SIGN_IDENTITY it is signed for distribution (hardened runtime, timestamp); without it, ad hoc.
set -eu
cd "$(dirname "$0")/.."

if [ ! -f editor/dist/index.html ]; then
  echo "error: editor/dist/index.html is missing; run 'mise run desktop:editor' first" >&2
  exit 1
fi

app=target/OpenStreamDeck.app
pkgid=$(cargo pkgid)
version=${pkgid##*[#@]}

cargo build --release --target aarch64-apple-darwin --target x86_64-apple-darwin

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$app/Contents/Frameworks"
lipo -create -output "$app/Contents/MacOS/openstreamdeck" \
  target/aarch64-apple-darwin/release/openstreamdeck target/x86_64-apple-darwin/release/openstreamdeck
cp macos/Info.plist "$app/Contents/"
/usr/libexec/PlistBuddy \
  -c "Add :CFBundleShortVersionString string $version" \
  -c "Add :CFBundleVersion string $version" \
  "$app/Contents/Info.plist"
node scripts/notices.mjs "$app/Contents/Resources/THIRD_PARTY_NOTICES.txt" \
  aarch64-apple-darwin x86_64-apple-darwin "Sparkle=$(mise where github:sparkle-project/Sparkle)/LICENSE"
xcrun actool ../../assets/AppIcon.icon --compile "$app/Contents/Resources" \
  --platform macosx --target-device mac --minimum-deployment-target 13.0 --app-icon AppIcon \
  --output-partial-info-plist target/AppIcon.plist --errors --warnings > /dev/null
rm -f target/AppIcon.plist

sparkle=$app/Contents/Frameworks/Sparkle.framework
ditto "$(mise where github:sparkle-project/Sparkle)/Sparkle.framework" "$sparkle"
# The app is not sandboxed, so Sparkle never uses its XPC services: https://sparkle-project.org/documentation/sandboxing/
rm -rf "$sparkle/XPCServices" "$sparkle/Versions/B/XPCServices"

if [ -n "${SIGN_IDENTITY:-}" ]; then
  set -- --sign "$SIGN_IDENTITY" --options runtime --timestamp
else
  set -- --sign -
fi
codesign --force "$@" "$sparkle/Versions/B/Autoupdate"
codesign --force "$@" "$sparkle/Versions/B/Updater.app"
codesign --force "$@" "$sparkle"
codesign --force "$@" --entitlements macos/OpenStreamDeck.entitlements "$app"
codesign --verify --strict "$app"
