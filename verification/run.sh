#!/usr/bin/env bash
# Reproduces the verification run for the EpicFight Blockbench rotation fix.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PATCH="/trae/shared/agv2_e07e045676f8fd0b9f0ca410847484e2281345bb/ef-fix-verify/epicfight-fix.patch"
COMMIT="5994b52dfa23cd7c5c7b16752251e03e764588c5"
WORK="${WORK:-/tmp/ef-fix-verify}"

rm -rf "$WORK"
mkdir -p "$WORK/base" "$WORK/fixed" "$WORK/out/base" "$WORK/out/fixed" "$WORK/deps"
if [ ! -d "$WORK/deps/node_modules/three" ]; then
  npm install --prefix "$WORK/deps" --no-audit --no-fund three@0.185.1 >/dev/null
fi
export NODE_PATH="$WORK/deps/node_modules"

git archive "$COMMIT" | tar -x -C "$WORK/base"
cp -a "$WORK/base/." "$WORK/fixed/"

echo "== git apply --check =="
(cd "$WORK/fixed" && git apply --check "$PATCH" && git apply "$PATCH")
echo "patched blob: $(git -C . hash-object "$WORK/fixed/epicfight_export.js")"
echo "shared  blob: $(git -C . hash-object "/trae/shared/agv2_e07e045676f8fd0b9f0ca410847484e2281345bb/ef-fix-verify/epicfight_export.js")"

echo "== node --check =="
node --check "$WORK/base/epicfight_export.js"
node --check "$WORK/fixed/epicfight_export.js"

for v in base fixed; do
  echo "== scenarios: $v =="
  node "verification/run_version.cjs" "$WORK/$v/epicfight_export.js" "$WORK/out/$v" > "$WORK/out/$v.json" 2> "$WORK/out/$v.log"
  node "verification/ik_test.cjs" "$WORK/$v/epicfight_export.js" > "$WORK/out/ik.$v.json"
  node "verification/manual_key_test.cjs" "$WORK/$v/epicfight_export.js" > "$WORK/out/manual.$v.json"
done
node "verification/coord_import_test.cjs" "$WORK/fixed/epicfight_export.js" > "$WORK/out/coord.fixed.json"

echo "== summary =="
node "verification/summarize.cjs" "$WORK/out"
