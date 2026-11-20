#!/usr/bin/env bash
# Two-pass EBU R128 mastering (−14 LUFS, −1 dBTP, 48 kHz / 24-bit) + muxing.
#   scripts/master.sh        → masters work/audio/*_raw.wav
#   scripts/master.sh mux    → also muxes every rendered picture in work/video into out/
# The with-VO files are produced only once assets/vo/vo-N.wav exist.
set -euo pipefail
cd "$(dirname "$0")/.."
A="work/audio"

master() {  # in out
  local s; s=$(ffmpeg -hide_banner -nostats -i "$1" -af "loudnorm=I=-14:TP=-1.0:LRA=9:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')
  ffmpeg -hide_banner -loglevel error -y -i "$1" -af "loudnorm=I=-14:TP=-1.0:LRA=9:measured_I=$(jq -r .input_i <<<"$s"):measured_TP=$(jq -r .input_tp <<<"$s"):measured_LRA=$(jq -r .input_lra <<<"$s"):measured_thresh=$(jq -r .input_thresh <<<"$s"):offset=$(jq -r .target_offset <<<"$s"):linear=true,aresample=48000" -c:a pcm_s24le "$2"
  echo "$(basename "$2"): $(ffmpeg -hide_banner -nostats -i "$2" -af ebur128=peak=true -f null - 2>&1 | grep -A12 Summary | grep -E ' I:' | tr -s ' ')"
}
MIXES=(novo); master "$A/mix_novo_raw.wav" "$A/mix_novo.wav"
if [[ -f "$A/mix_vo_raw.wav" ]]; then MIXES=(vo novo); master "$A/mix_vo_raw.wav" "$A/mix_vo.wav"; fi

if [[ "${1:-}" == "mux" ]]; then
  mkdir -p out/audio
  cp "$A/mix_novo.wav" out/audio/ETRA-GraphicDesign_45s_mix_no-VO.wav
  [[ -f "$A/mix_vo.wav" ]] && cp "$A/mix_vo.wav" out/audio/ETRA-GraphicDesign_45s_mix_with-VO.wav
  [[ -f "$A/vo.wav" ]] && ffmpeg -hide_banner -loglevel error -y -i "$A/vo.wav" -c:a pcm_s24le out/audio/ETRA-GraphicDesign_VO_only_45s.wav
  for F in v h s; do
    PIC="work/video/${F}45.mp4"; [[ -f "$PIC" ]] || continue
    AR=$(case $F in v) echo 9x16;; h) echo 16x9;; s) echo 1x1;; esac)
    for MIX in "${MIXES[@]}"; do
      SUF=$([[ $MIX == vo ]] && echo "" || echo "_no-vo")
      ffmpeg -hide_banner -loglevel error -y -i "$PIC" -i "$A/mix_${MIX}.wav" -map 0:v -map 1:a -c:v copy \
        -c:a aac -b:a 320k -ar 48000 -shortest -movflags +faststart "out/ETRA-GraphicDesign_45s_${AR}${SUF}.mp4"
      echo "→ out/ETRA-GraphicDesign_45s_${AR}${SUF}.mp4"
    done
  done
fi
