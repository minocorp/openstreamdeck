#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

desktop=../desktop
data=$(mktemp -d)
pid=
cleanup() {
  [[ -z $pid ]] || kill "$pid" 2>/dev/null || true
  rm -rf "$data"
}
trap cleanup EXIT

# Port 0 takes any free port, so a desktop already running on this Mac is left alone.
cat >"$data/config.json" <<'JSON'
{"version": 1, "port": 0, "default_profile_id": "p_main",
 "profiles": [{"id": "p_main", "name": "Main", "pages": [{"buttons": []}]}]}
JSON

cargo build --manifest-path "$desktop/Cargo.toml" --example dev
"${CARGO_TARGET_DIR:-$desktop/target}/debug/examples/dev" "$data" >"$data/log" &
pid=$!

editor=
for _ in $(seq 100); do
  editor=$(sed -n 's/^editor //p' "$data/log")
  [[ -z $editor ]] || break
  kill -0 "$pid"
  sleep 0.1
done
[[ -n $editor ]] || { echo "The desktop did not start." >&2; exit 1; }

OPENSTREAMDECK_EDITOR=$editor swift test --package-path DeckKit --filter LiveDesktopTests
