#!/usr/bin/env bash
# Build the standalone recorded demo and publish it to the gh-pages branch.
#
# This avoids a workflow file, which a fine-grained PAT without the `workflow`
# scope cannot push. Run it after changing the demo player or its assets:
#
#   ./scripts/deploy-demo.sh
#
# Then set Settings -> Pages -> Deploy from a branch -> gh-pages / (root), once.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$ROOT/.deploy-demo"
BASE="/dragoman/"

cd "$ROOT/frontend"
VITE_BASE="$BASE" npm run build
# The Pages root is the demo, not the dashboard.
cp dist/demo/index.html dist/index.html

rm -rf "$TMP"
mkdir -p "$TMP"
cp -a dist/. "$TMP/"

cd "$TMP"
git init -q
git checkout -q -b gh-pages
git add -A
git -c user.name="Dragoman demo" -c user.email="demo@dragoman.local" \
  commit -q -m "Deploy recorded demo"
git remote add origin "$(git -C "$ROOT" remote get-url origin)"
git push -f origin gh-pages

cd "$ROOT"
rm -rf "$TMP"
echo
echo "Published gh-pages. If the site is not live yet, enable"
echo "Settings -> Pages -> Deploy from a branch -> gh-pages / (root)."
