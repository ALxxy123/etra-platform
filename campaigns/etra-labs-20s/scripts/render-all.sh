#!/usr/bin/env bash
# Renders the three layouts (silent video; audio is mixed separately and muxed by scripts/master.sh).
set -e
cd "$(dirname "$0")/.."
mkdir -p output/video
for C in 9x16 16x9 1x1; do
  [[ -f output/video/$C.ok ]] && continue
  npx remotion render src/index.ts Ad-$C output/video/ETRA-Labs_$C.silent.mp4 --muted --concurrency=4 --gl=swangle --crf=14 --log=info
  touch output/video/$C.ok
done
echo RENDER DONE
