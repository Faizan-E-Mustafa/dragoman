#!/usr/bin/env bash
# Build the standalone recorded demo as a static folder.
#
# It needs no backend, LiveKit, keys or GitHub. Upload the resulting
# demo-dist/ to any static host, or copy it into an existing site.
#
#   ./scripts/build-demo.sh
#   VITE_BASE=/dragoman/demo/ ./scripts/build-demo.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE="${VITE_BASE:-/}"
OUT="$ROOT/demo-dist"

cd "$ROOT/frontend"
VITE_BASE="$BASE" npm run build

rm -rf "$OUT"
mkdir -p "$OUT/demo"
cp -a dist/assets "$OUT/assets"
cp -a dist/demo/. "$OUT/demo/"
cp dist/demo/index.html "$OUT/index.html"
cp dist/favicon.svg "$OUT/favicon.svg"

echo
echo "Built $OUT"
echo "Upload that folder to Netlify, Vercel, Cloudflare Pages, S3, nginx,"
echo "or copy its contents into the demo path of an existing site."
