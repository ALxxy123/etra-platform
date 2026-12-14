#!/usr/bin/env bash
# Render every deliverable. Video is rendered once per format (muted, H.264, Rec.709, 60 fps)
# and the audio variants are muxed with ffmpeg (AAC-LC 320 kb/s, 48 kHz) — no re-encode of video.
# Usage: bash scripts/render_all.sh [quick]   (quick = vertical only)
set -euo pipefail
cd "$(dirname "$0")/.."
ID=ETRA-SQL-ML-PracticalJourney
OUT=output/sql-ml-practical
VID=$OUT/_video
mkdir -p "$OUT" "$VID"

render () { # id file props
  npx remotion render "$1" "$VID/$2" --muted --props="$3" --log=error
}
mux () { # video audio out
  ffmpeg -nostdin -hide_banner -loglevel error -y -i "$1" -i "$2" -map 0:v:0 -map 1:a:0 \
    -c:v copy -c:a aac -b:a 320k -ar 48000 -ac 2 -shortest -movflags +faststart "$3"
}
silent () { # video out
  ffmpeg -nostdin -hide_banner -loglevel error -y -i "$1" -c:v copy -an -movflags +faststart "$2"
}

NOSUB='{"subtitles":false,"audio":"none"}'
SUB='{"subtitles":true,"audio":"none"}'
A=public/audio/mix

render "$ID" vertical.mp4 "$NOSUB"
mux "$VID/vertical.mp4" $A/main_full.wav      "$OUT/ETRA_SQL-ML_PracticalJourney_9x16_1080x1920.mp4"
mux "$VID/vertical.mp4" $A/main_no_music.wav  "$OUT/ETRA_SQL-ML_PracticalJourney_9x16_NoMusic.mp4"
mux "$VID/vertical.mp4" $A/main_no_vo.wav     "$OUT/ETRA_SQL-ML_PracticalJourney_9x16_NoVO.mp4"
[ "${1:-}" = quick ] && exit 0

render "$ID" vertical_sub.mp4 "$SUB"
mux "$VID/vertical_sub.mp4" $A/main_full.wav "$OUT/ETRA_SQL-ML_PracticalJourney_9x16_ArabicSubtitles.mp4"

render "$ID-Landscape" landscape.mp4 "$NOSUB"
mux "$VID/landscape.mp4" $A/main_full.wav "$OUT/ETRA_SQL-ML_PracticalJourney_16x9_1920x1080.mp4"

render "$ID-Square" square.mp4 "$NOSUB"
mux "$VID/square.mp4" $A/main_full.wav "$OUT/ETRA_SQL-ML_PracticalJourney_1x1_1080x1080.mp4"

render "$ID-Cutdown15" cutdown15.mp4 "$NOSUB"
mux "$VID/cutdown15.mp4" $A/cut15_full.wav "$OUT/ETRA_SQL-ML_Cutdown_15s_9x16.mp4"

npx remotion still "$ID-Cover-Vertical" "$OUT/ETRA_SQL-ML_Cover_Vertical_1080x1920.png" --log=error
npx remotion still "$ID-Cover-Horizontal" "$OUT/ETRA_SQL-ML_Cover_Horizontal_1920x1080.png" --log=error
SCALE=1 node scripts/frames.mjs "$OUT/ad-frames" "$ID:1060,1440,1760,2240,2690"
cp $A/vo_master.wav "$OUT/ETRA_SQL-ML_VoiceOver_48k.wav"
python3 -I scripts/write_srt.py
