#!/usr/bin/env bash
# Reproduces the round-4 verification run (cumulative patch + host keyspace adaptation).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
SHARED="/trae/shared/agv2_cb0003f2184529974d018628cf4a5789d5e6253f/ef-anim-keyspace-fix"
PATCH="$SHARED/epicfight-cumulative.patch"
SHARED_JS="$SHARED/epicfight_export.js"
COMMIT="5994b52dfa23cd7c5c7b16752251e03e764588c5"
WORK="${WORK:-/tmp/ef-fix-verify-r4}"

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
echo "patched sha256: $(sha256sum "$WORK/fixed/epicfight_export.js" | cut -d' ' -f1)"
echo "shared  sha256: $(sha256sum "$SHARED_JS" | cut -d' ' -f1)"
cmp "$WORK/fixed/epicfight_export.js" "$SHARED_JS" && echo "patched file == shared file"

echo "== node --check =="
node --check "$WORK/base/epicfight_export.js"
node --check "$WORK/fixed/epicfight_export.js"

echo "== debug residue grep =="
node -e '
const fs = require("fs");
const src = fs.readFileSync(process.argv[1], "utf8");
const patterns = ["debugReport", "127.0.0.1", "7777", "fetch(", "localhost", "XMLHttpRequest"];
const out = {};
for (const p of patterns) out[p] = (src.match(new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length;
fs.writeFileSync(process.argv[2], JSON.stringify(out));
' "$WORK/fixed/epicfight_export.js" "$WORK/out/debug.grep.json"
cat "$WORK/out/debug.grep.json"; echo

for v in base fixed; do
  echo "== scenarios: $v =="
  node "verification/run_version.cjs" "$WORK/$v/epicfight_export.js" "$WORK/out/$v" > "$WORK/out/$v.json" 2> "$WORK/out/$v.log"
  node "verification/ik_test.cjs" "$WORK/$v/epicfight_export.js" > "$WORK/out/ik.$v.json"
  node "verification/handkey_test.cjs" "$WORK/$v/epicfight_export.js" > "$WORK/out/handkey.$v.json"
done
node "verification/hook_test.cjs" "$WORK/fixed/epicfight_export.js" > "$WORK/out/hook.fixed.json"
node "verification/coord_import_test.cjs" "$WORK/fixed/epicfight_export.js" > "$WORK/out/coord.fixed.json"
node "verification/hostspace_test.cjs" "$WORK/fixed/epicfight_export.js" > "$WORK/out/hostspace.fixed.json"
node "verification/compat_test.cjs" "$WORK/fixed/epicfight_export.js" > "$WORK/out/compat.round4.json"
if [ -n "${ROUND1_PLUGIN:-}" ]; then
  node "verification/compat_test.cjs" "$ROUND1_PLUGIN" > "$WORK/out/compat.round1.json"
fi

echo "== summary =="
node "verification/summarize.cjs" "$WORK/out"
