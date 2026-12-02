#!/usr/bin/env bash
# Rebuild all PNG icons from the SVG sources. Requires rsvg-convert (librsvg2-bin).
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p build/icons src/assets

rsvg-convert -w 1024 -h 1024 build/icon.svg -o build/icon.png
for size in 16 32 48 64 128 256 512; do
  rsvg-convert -w "$size" -h "$size" build/icon.svg -o "build/icons/${size}x${size}.png"
done

cp build/icons/512x512.png src/assets/icon.png
rsvg-convert -w 64 -h 64 build/tray.svg -o src/assets/tray.png
rsvg-convert -w 64 -h 64 build/tray-unread.svg -o src/assets/tray-unread.png

echo "Icons written to build/icons and src/assets."
