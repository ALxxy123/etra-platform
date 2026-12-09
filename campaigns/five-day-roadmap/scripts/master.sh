#!/usr/bin/env bash
# Masters the mixes (two-pass loudnorm → −14 LUFS, −1.5 dBTP true peak) and muxes every deliverable.
set -euo pipefail
cd "$(dirname "$0")/.."
O=output/five-day-roadmap; A=$O/audio; FIN=$O/final; mkdir -p $FIN/audio $FIN/subtitles
DUR=$(jq -r .duration src/campaigns/five-day-roadmap/config/timeline.json)
master() { # in out
  local J; J=$(ffmpeg -hide_banner -nostats -i "$1" -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/{/,/}/p')
  ffmpeg -hide_banner -loglevel error -y -i "$1" -af "loudnorm=I=-14:TP=-1.5:LRA=11:linear=true:measured_I=$(jq -r .input_i <<<"$J"):measured_TP=$(jq -r .input_tp <<<"$J"):measured_LRA=$(jq -r .input_lra <<<"$J"):measured_thresh=$(jq -r .input_thresh <<<"$J"):offset=$(jq -r .target_offset <<<"$J"),aresample=48000" -c:a pcm_s24le "$2"
}
master $A/mix_full.wav $FIN/audio/ETRA-FiveDay-Roadmap_mix_full.wav
master $A/mix_no_music.wav $FIN/audio/ETRA-FiveDay-Roadmap_mix_no-music.wav
master $A/mix_no_vo.wav $FIN/audio/ETRA-FiveDay-Roadmap_mix_no-voiceover.wav
master $A/vo.wav $FIN/audio/ETRA-FiveDay-Roadmap_voiceover-only.wav
python3 scripts/srt.py $FIN/subtitles/ETRA-FiveDay-Roadmap_ar.srt
TAGS=(-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv)
# Remotion tags only the matrix; write full Rec.709 VUI (primaries / transfer / matrix, limited range) into the stream without re-encoding
BSF="h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1:video_full_range_flag=0"
mux() { # video audio out
  ffmpeg -hide_banner -loglevel error -y -i "$1" -i "$2" -map 0:v -map 1:a -c:v copy -bsf:v "$BSF" "${TAGS[@]}" -c:a aac -b:a 256k -ar 48000 -t "$DUR" -movflags +faststart "$3"
}
for F in 9x16 16x9 1x1; do
  V=$O/video/picture_$F.mp4
  mux $V $FIN/audio/ETRA-FiveDay-Roadmap_mix_full.wav $FIN/ETRA-FiveDay-Roadmap_$F.mp4
  mux $V $FIN/audio/ETRA-FiveDay-Roadmap_mix_no-music.wav $FIN/ETRA-FiveDay-Roadmap_${F}_no-music.mp4
  mux $V $FIN/audio/ETRA-FiveDay-Roadmap_mix_no-voiceover.wav $FIN/ETRA-FiveDay-Roadmap_${F}_no-voiceover.mp4
  # subtitled: captions layer composited over the clean picture (one re-encode, same CRF, Rec.709 tagged)
  ffmpeg -hide_banner -loglevel error -y -i $V -i $O/video/captions_$F.mov -i $FIN/audio/ETRA-FiveDay-Roadmap_mix_full.wav \
    -filter_complex "[0:v][1:v]overlay=0:0:format=auto,format=yuv420p[v]" -map "[v]" -map 2:a -c:v libx264 -preset slow -crf 15 "${TAGS[@]}" \
    -c:a aac -b:a 256k -ar 48000 -t "$DUR" -movflags +faststart $FIN/ETRA-FiveDay-Roadmap_${F}_subtitled-ar.mp4
done
mkdir -p $FIN/covers && cp $O/covers/*.png $FIN/covers/
echo "master done"; ls -la $FIN
