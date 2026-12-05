#!/usr/bin/env bash
# Two-pass EBU R128 mastering (−14 LUFS, −1.5 dBTP pre-AAC → ≤ −1 dBTP after encoding, 48 kHz/24-bit) and mux.
#   scripts/master.sh          masters output/audio/mix_*.wav and muxes every output/video/*.silent.mp4
set -euo pipefail
cd "$(dirname "$0")/.."
A=output/audio; N=ETRA-Labs
master() {
  local s; s=$(ffmpeg -hide_banner -nostats -i "$1" -af "loudnorm=I=-14:TP=-1.5:LRA=9:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')
  ffmpeg -hide_banner -loglevel error -y -i "$1" -af "loudnorm=I=-14:TP=-1.5:LRA=9:measured_I=$(jq -r .input_i <<<"$s"):measured_TP=$(jq -r .input_tp <<<"$s"):measured_LRA=$(jq -r .input_lra <<<"$s"):measured_thresh=$(jq -r .input_thresh <<<"$s"):offset=$(jq -r .target_offset <<<"$s"):linear=true,aresample=48000" -c:a pcm_s24le "$2"
  echo "$(basename "$2"): $(ffmpeg -hide_banner -nostats -i "$2" -af ebur128=peak=true -f null - 2>&1 | grep -A12 Summary | grep -E ' I:' | tr -s ' ')"
}
mkdir -p output/final/audio
master $A/mix_full.wav     output/final/audio/${N}_mix_full.wav
master $A/mix_no_music.wav output/final/audio/${N}_mix_no-music.wav
master $A/mix_no_vo.wav    output/final/audio/${N}_mix_no-voiceover.wav
ffmpeg -hide_banner -loglevel error -y -i $A/vo.wav -c:a pcm_s24le output/final/audio/${N}_voiceover-only.wav
for V in output/video/*.silent.mp4; do
  [[ -f "$V" ]] || continue
  F=$(basename "$V" .silent.mp4 | sed "s/^${N}_//")
  for MIX in full no-music no-voiceover; do
    SUF=$([[ $MIX == full ]] && echo "" || echo "_$MIX")
    ffmpeg -hide_banner -loglevel error -y -i "$V" -i output/final/audio/${N}_mix_${MIX}.wav -map 0:v -map 1:a -c:v copy \
      -c:a aac -b:a 320k -ar 48000 -shortest -movflags +faststart "output/final/${N}_${F}${SUF}.mp4"
    echo "→ output/final/${N}_${F}${SUF}.mp4"
  done
done
