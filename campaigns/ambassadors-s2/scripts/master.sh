#!/usr/bin/env bash
# Two-pass EBU R128 mastering + final muxing.
#   scripts/master.sh 45      → work/audio/45/{mix_vo,mix_novo}.wav (−14 LUFS, −1 dBTP, 48 kHz / 24-bit)
#   scripts/master.sh 45 mux  → also muxes every rendered picture for that cut into out/
set -euo pipefail
cd "$(dirname "$0")/.."
CUT="${1:-45}"; A="work/audio/$CUT"
TARGET_I=-14; TARGET_TP=-1.0; TARGET_LRA=9

master() {  # in out
  local stats
  stats=$(ffmpeg -hide_banner -nostats -i "$1" -af "loudnorm=I=$TARGET_I:TP=$TARGET_TP:LRA=$TARGET_LRA:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')
  local mi mtp mlra mth off
  mi=$(jq -r .input_i <<<"$stats"); mtp=$(jq -r .input_tp <<<"$stats"); mlra=$(jq -r .input_lra <<<"$stats")
  mth=$(jq -r .input_thresh <<<"$stats"); off=$(jq -r .target_offset <<<"$stats")
  ffmpeg -hide_banner -loglevel error -y -i "$1" -af "loudnorm=I=$TARGET_I:TP=$TARGET_TP:LRA=$TARGET_LRA:measured_I=$mi:measured_TP=$mtp:measured_LRA=$mlra:measured_thresh=$mth:offset=$off:linear=true,aresample=48000" \
    -c:a pcm_s24le "$2"
  echo "$(basename "$2"): $(ffmpeg -hide_banner -nostats -i "$2" -af ebur128=peak=true -f null - 2>&1 | grep -A12 Summary | grep -E ' I:|Peak:' | tr -s ' ' | tr '\n' ' ')"
}
master "$A/mix_vo_raw.wav" "$A/mix_vo.wav"
master "$A/mix_novo_raw.wav" "$A/mix_novo.wav"
ffmpeg -hide_banner -loglevel error -y -i "$A/vo.wav" -c:a pcm_s24le "$A/vo_24.wav"

if [[ "${2:-}" == "mux" ]]; then
  mkdir -p out/audio
  cp "$A/mix_vo.wav" "out/audio/ETRA-Ambassadors_${CUT}s_mix_with-VO.wav"
  cp "$A/mix_novo.wav" "out/audio/ETRA-Ambassadors_${CUT}s_mix_no-VO.wav"
  cp "$A/vo_24.wav" "out/audio/ETRA-Ambassadors_VO_only_${CUT}s.wav"
  for F in v h; do
    PIC="work/video/${F}${CUT}.mp4"; [[ -f "$PIC" ]] || continue
    AR=$([[ $F == v ]] && echo 9x16 || echo 16x9)
    for MIX in vo novo; do
      SUF=$([[ $MIX == vo ]] && echo "" || echo "_no-vo")
      ffmpeg -hide_banner -loglevel error -y -i "$PIC" -i "$A/mix_${MIX}.wav" -map 0:v -map 1:a -c:v copy \
        -c:a aac -b:a 320k -ar 48000 -shortest -movflags +faststart "out/ETRA-Ambassadors_${CUT}s_${AR}${SUF}.mp4"
      echo "→ out/ETRA-Ambassadors_${CUT}s_${AR}${SUF}.mp4"
    done
  done
fi
