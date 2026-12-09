#!/usr/bin/env bash
# Renders the three formats (silent picture, H.264 Rec.709) + the transparent caption layers + covers.
# Resumable: a finished file gets a .ok marker and is skipped on the next run.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=output/five-day-roadmap; mkdir -p $OUT/video $OUT/covers
P=ETRA-Networking-FiveDay-Roadmap
cid() { [ "$1" = 9x16 ] && echo $P || echo $P-$1; }   # the 9:16 master carries the campaign ID itself
for F in 9x16 16x9 1x1; do
  if [ ! -f $OUT/video/picture_$F.ok ]; then
    npx remotion render src/index.ts $(cid $F) $OUT/video/picture_$F.mp4 --muted --color-space=bt709 --crf=14 --log=error && touch $OUT/video/picture_$F.ok
  fi
  if [ ! -f $OUT/video/captions_$F.ok ]; then
    npx remotion render src/index.ts Captions-$F $OUT/video/captions_$F.mov --codec=prores --prores-profile=4444 --pixel-format=yuva444p10le --image-format=png --muted --log=error && touch $OUT/video/captions_$F.ok
  fi
  npx remotion still src/index.ts Cover-$F $OUT/covers/cover_$F.png --log=error
done
for F in 9x16 16x9 1x1; do for K in picture captions; do [ -f $OUT/video/${K}_$F.ok ] || { echo "MISSING ${K}_$F"; exit 1; }; done; done
echo "render done"
