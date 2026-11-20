#!/usr/bin/env bash
# Two-pass EBU R128 mastering (−14 LUFS, −1 dBTP, 48 kHz/24-bit) + mux.   scripts/master.sh <cut> [mux]
set -euo pipefail
cd "$(dirname "$0")/.."
CUT="${1:-50}"; A="work/audio/$CUT"
master() {
  local s; s=$(ffmpeg -hide_banner -nostats -i "$1" -af "loudnorm=I=-14:TP=-1.0:LRA=9:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')
  ffmpeg -hide_banner -loglevel error -y -i "$1" -af "loudnorm=I=-14:TP=-1.0:LRA=9:measured_I=$(jq -r .input_i <<<"$s"):measured_TP=$(jq -r .input_tp <<<"$s"):measured_LRA=$(jq -r .input_lra <<<"$s"):measured_thresh=$(jq -r .input_thresh <<<"$s"):offset=$(jq -r .target_offset <<<"$s"):linear=true,aresample=48000" -c:a pcm_s24le "$2"
  echo "$(basename "$2"): $(ffmpeg -hide_banner -nostats -i "$2" -af ebur128=peak=true -f null - 2>&1 | grep -A12 Summary | grep -E ' I:' | tr -s ' ')"
}
master "$A/mix_novo_raw.wav" "$A/mix_novo.wav"
master "$A/mix_vo_raw.wav" "$A/mix_vo.wav"
if [[ "${2:-}" == "mux" ]]; then
  mkdir -p out/audio
  cp "$A/mix_vo.wav" "out/audio/ETRA-NextExperience_${CUT}s_mix_with-VO.wav"
  cp "$A/mix_novo.wav" "out/audio/ETRA-NextExperience_${CUT}s_mix_no-VO.wav"
  ffmpeg -hide_banner -loglevel error -y -i "$A/vo.wav" -c:a pcm_s24le "out/audio/ETRA-NextExperience_VO_only_${CUT}s.wav"
  for MIX in vo novo; do
    SUF=$([[ $MIX == vo ]] && echo "" || echo "_no-vo")
    ffmpeg -hide_banner -loglevel error -y -i "work/video/v${CUT}.mp4" -i "$A/mix_${MIX}.wav" -map 0:v -map 1:a -c:v copy \
      -c:a aac -b:a 320k -ar 48000 -shortest -movflags +faststart "out/ETRA-NextExperience_${CUT}s_9x16${SUF}.mp4"
    echo "→ out/ETRA-NextExperience_${CUT}s_9x16${SUF}.mp4"
  done
fi
