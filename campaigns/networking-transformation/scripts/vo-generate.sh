#!/usr/bin/env bash
# Generates Lama - Youthful takes via the ElevenLabs API.
# The API key is never stored here: set ELEVENLABS_API_KEY, or run inside an environment whose
# network proxy injects the xi-api-key header (the dummy value below is then replaced).
set -euo pipefail
cd "$(dirname "$0")/.."
VOICE_ID=$(node -e "console.log(require('./src/campaigns/networking-transformation/config/campaign.json').voice.voiceId)")
MODEL=$(node -e "console.log(require('./src/campaigns/networking-transformation/config/campaign.json').voice.modelId)")
TEXT_FILE=${TEXT_FILE:-scripts/vo-text.txt}
OUT=public/audio/voiceover; mkdir -p "$OUT"
for SEED in ${SEEDS:-11 23 37}; do
  jq -n --rawfile text "$TEXT_FILE" --arg model "$MODEL" --argjson seed "$SEED" \
    '{text: ($text|rtrimstr("\n")), model_id: $model, seed: $seed}' > /tmp/vo-body.json
  curl -sS -f -X POST "https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_192" \
    -H "xi-api-key: ${ELEVENLABS_API_KEY:-proxy-injected}" -H 'Content-Type: application/json' \
    --data @/tmp/vo-body.json -o "$OUT/lama-seed${SEED}-source.mp3"
  echo "seed $SEED → $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/lama-seed${SEED}-source.mp3")s"
done
