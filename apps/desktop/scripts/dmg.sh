#!/bin/sh
# Packs target/OpenStreamDeck.app into target/OpenStreamDeck-<version>.dmg, next to a link to Applications.
# With SIGN_IDENTITY the disk image is signed too.
set -eu
cd "$(dirname "$0")/.."

app=target/OpenStreamDeck.app
version=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$app/Contents/Info.plist")
dmg=target/OpenStreamDeck-$version.dmg
stage=target/dmg

rm -rf "$stage" "$dmg"
mkdir "$stage"
ditto "$app" "$stage/OpenStreamDeck.app"
ln -s /Applications "$stage/Applications"
hdiutil create -quiet -volname OpenStreamDeck -srcfolder "$stage" -format UDZO "$dmg"
rm -rf "$stage"

if [ -n "${SIGN_IDENTITY:-}" ]; then
  codesign --sign "$SIGN_IDENTITY" --timestamp "$dmg"
fi
echo "$dmg"
