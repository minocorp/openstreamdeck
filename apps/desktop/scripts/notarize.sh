#!/bin/sh
# Has Apple notarize a signed app or disk image and staples the ticket to it, so that it opens without asking Apple.
# Usage: scripts/notarize.sh <app or dmg>, with APPLE_API_KEY_PATH, APPLE_API_KEY_ID and APPLE_API_ISSUER set.
set -eu

target=$1
upload=$target
if [ -d "$target" ]; then
  upload=${target%.app}.zip
  ditto -c -k --keepParent "$target" "$upload"
fi

auth="--key $APPLE_API_KEY_PATH --key-id $APPLE_API_KEY_ID --issuer $APPLE_API_ISSUER"
# shellcheck disable=SC2086
result=$(xcrun notarytool submit "$upload" $auth --wait --timeout 2h --output-format json) || true
if [ "$upload" != "$target" ]; then rm "$upload"; fi
echo "$result"
if [ "$(echo "$result" | jq -r .status)" != Accepted ]; then
  id=$(echo "$result" | jq -r '.id // empty')
  # shellcheck disable=SC2086
  if [ -n "$id" ]; then xcrun notarytool log "$id" $auth; fi
  exit 1
fi
xcrun stapler staple "$target"
