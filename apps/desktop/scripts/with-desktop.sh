#!/bin/sh
# Runs a command against a desktop started on a throwaway folder and a free port, with its editor link in
# OPENSTREAMDECK_EDITOR.
# Usage: scripts/with-desktop.sh <command> [<argument>]...
set -eu

desktop=$(cd "$(dirname "$0")/.." && pwd)
data=$(mktemp -d)
echo '{"version":1,"port":0,"default_profile_id":"p","profiles":[{"id":"p","name":"Main","pages":[{"buttons":[]}]}]}' \
  > "$data/config.json"
cargo build --locked --manifest-path "$desktop/Cargo.toml" --example dev
"${CARGO_TARGET_DIR:-$desktop/target}/debug/examples/dev" "$data" > "$data/log" &
pid=$!
trap 'kill $pid 2>/dev/null || true; wait $pid 2>/dev/null || true; rm -rf "$data"' EXIT

until OPENSTREAMDECK_EDITOR=$(sed -n 's/^editor //p' "$data/log") && [ -n "$OPENSTREAMDECK_EDITOR" ]; do
  kill -0 $pid
  sleep 0.2
done
export OPENSTREAMDECK_EDITOR
"$@"
