#!/usr/bin/env bash
# Extra deliverables, all cut from or rendered with the same masters/config:
#   teaser (12.85 s, every format) · 4K vertical master · five full-resolution ad frames
set -euo pipefail
cd "$(dirname "$0")/.."
O=output/sql-ml-launch; FIN=$O/final; mkdir -p $FIN/teaser $FIN/frames $O/video
# teaser: from the completed journey (the inserted VO silence) through the reveal and the full end card
T0=$(python3 -c "import json;t=json.load(open('src/campaigns/sql-ml-launch/config/timeline.json'));print(round(t['s4']['drop']-0.39,3))")
DUR=$(jq -r .duration src/campaigns/sql-ml-launch/config/timeline.json); TD=$(python3 -c "print(round($DUR-$T0,3))")
for F in 9x16 16x9 1x1; do
  ffmpeg -hide_banner -loglevel error -y -ss $T0 -i $FIN/ETRA-SQL-ML-Launch_$F.mp4 -t $TD \
    -vf "fade=t=in:st=0:d=0.25,format=yuv420p" -af "afade=t=in:st=0:d=0.25" -c:v libx264 -preset slow -crf 15 \
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -c:a aac -b:a 256k -ar 48000 -movflags +faststart $FIN/teaser/ETRA-SQL-ML-Launch_teaser_$F.mp4
done
# five ad frames, rendered at full resolution from the composition (not grabbed from the compressed video)
SCALE=1 node scripts/stills.mjs 9x16 3.3,10.1,14.95,20.85,27.85 $FIN/frames
SCALE=1 node scripts/stills.mjs 16x9 20.85,33.8 $FIN/frames
# 4K vertical master (2160×3840) — the same composition rendered at scale 2, muxed with the mastered mix
if [ ! -f $O/video/picture_9x16_4k.ok ]; then
  npx remotion render src/index.ts ETRA-SQL-ML-OfficialLaunch $O/video/picture_9x16_4k.mp4 --scale=2 --muted --color-space=bt709 --crf=16 --log=error && touch $O/video/picture_9x16_4k.ok
fi
ffmpeg -hide_banner -loglevel error -y -i $O/video/picture_9x16_4k.mp4 -i $FIN/audio/ETRA-SQL-ML-Launch_mix_full.wav -map 0:v -map 1:a -c:v copy \
  -bsf:v "h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1:video_full_range_flag=0" \
  -c:a aac -b:a 256k -ar 48000 -t $DUR -movflags +faststart $FIN/ETRA-SQL-ML-Launch_9x16_4K.mp4
echo "extras done"; ls -la $FIN/teaser $FIN/frames $FIN/*4K*
