#!/usr/bin/env bash
# Resumable: renders 10 s chunks (skipping finished ones), then joins them losslessly.
set -e
cd "$(dirname "$0")/.."   # run as scripts/render-all.sh
job() { # format cut duration dpr
  local F=$1 C=$2 D=$3 R=$4 dir="work/chunks/$1$2"; mkdir -p "$dir"; : > "$dir/list.txt"
  for ((a=0; a<D; a+=10)); do b=$((a+10 > D ? D : a+10)); out="$dir/$(printf %03d $a).mp4"
    if [[ ! -f "$out.ok" ]]; then node scripts/render.mjs --format $F --cut $C --dpr $R --from $a --to $b --out "$out" && touch "$out.ok"; fi
    echo "file '$(basename "$out")'" >> "$dir/list.txt"; done
  ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i "$dir/list.txt" -c copy -movflags +faststart "work/video/$F$C.mp4"
  echo "→ joined work/video/$F$C.mp4"
}
job v 15 15 1
job h 15 15 1
job v 68 68 1
job h 68 68 2
echo ALL DONE
