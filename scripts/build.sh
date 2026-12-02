#!/usr/bin/env bash
# Build the AppImage. Requires Node.js 22+ and npm.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d node_modules ]; then
  npm install
fi

npm run pack:appimage

echo
echo "AppImage written to:"
ls -1 dist/*.AppImage
