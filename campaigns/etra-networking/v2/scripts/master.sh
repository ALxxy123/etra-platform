#!/usr/bin/env bash
# Two-pass EBU R128 mastering (−14 LUFS, −1.5 dBTP before AAC → ≤ −1 dBTP after, 48 kHz/24-bit) + mux.   scripts/master.sh <cut> [mux]
set -euo pipefail
cd "$(dirname "$0")/.."
CUT="${1:-68}"; A="work/audio/$CUT"; NAME="ETRA-NetworkingBootcamp-v2"
master() {
  local s; s=$(ffmpeg -hide_banner -nostats -i "$1" -af "loudnorm=I=-14:TP=-1.5:LRA=9:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')
  ffmpeg -hide_banner -loglevel error -y -i "$1" -af "loudnorm=I=-14:TP=-1.5:LRA=9:measured_I=$(jq -r .input_i <<<"$s"):measured_TP=$(jq -r .input_tp <<<"$s"):measured_LRA=$(jq -r .input_lra <<<"$s"):measured_thresh=$(jq -r .input_thresh <<<"$s"):offset=$(jq -r .target_offset <<<"$s"):linear=true,aresample=48000" -c:a pcm_s24le "$2"
  echo "$(basename "$2"): $(ffmpeg -hide_banner -nostats -i "$2" -af ebur128=peak=true -f null - 2>&1 | grep -A12 Summary | grep -E ' I:' | tr -s ' ')"
}
master "$A/mix_novo_raw.wav" "$A/mix_novo.wav"
master "$A/mix_vo_raw.wav" "$A/mix_vo.wav"
if [[ "${2:-}" == "mux" ]]; then
  mkdir -p out/audio
  cp "$A/mix_vo.wav" "out/audio/${NAME}_${CUT}s_mix_with-VO.wav"
  cp "$A/mix_novo.wav" "out/audio/${NAME}_${CUT}s_mix_no-VO.wav"
  ffmpeg -hide_banner -loglevel error -y -i "$A/vo.wav" -c:a pcm_s24le "out/audio/${NAME}_${CUT}s_VO_only.wav"
  for F in h v; do
    V="work/video/${F}${CUT}.mp4"; [[ -f "$V" ]] || continue
    W=$(ffprobe -v error -select_streams v -show_entries stream=width -of csv=p=0 "$V")
    TAG=$([[ $F == v ]] && echo "9x16" || ([[ $W -ge 3840 ]] && echo "16x9_4K" || echo "16x9"))
    for MIX in vo novo; do
      SUF=$([[ $MIX == vo ]] && echo "" || echo "_no-vo")
      ffmpeg -hide_banner -loglevel error -y -i "$V" -i "$A/mix_${MIX}.wav" -map 0:v -map 1:a -c:v copy \
        -c:a aac -b:a 320k -ar 48000 -shortest -movflags +faststart "out/${NAME}_${CUT}s_${TAG}${SUF}.mp4"
      echo "→ out/${NAME}_${CUT}s_${TAG}${SUF}.mp4"
    done
  done
fi
