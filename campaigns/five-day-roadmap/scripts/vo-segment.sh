#!/usr/bin/env bash
# Generates one sentence of the voiceover on its own (same voice/model), conditioned on the text before it
# so the delivery continues the full take. Usage: scripts/vo-segment.sh "<text>" "<previous text>" <seed> <out.mp3>
set -euo pipefail
cd "$(dirname "$0")/.."
C=src/campaigns/five-day-roadmap/config/campaign.json
VOICE_ID=$(jq -r .voice.voiceId $C); MODEL=$(jq -r .voice.modelId $C)
jq -n --arg text "$1" --arg prev "$2" --arg model "$MODEL" --argjson seed "$3" \
  '{text: $text, model_id: $model, seed: $seed} + (if $prev == "" then {} else {previous_text: $prev} end)' > /tmp/vo-seg.json
curl -sS -f -X POST "https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_192" \
  -H "xi-api-key: ${ELEVENLABS_API_KEY:-proxy-injected}" -H 'Content-Type: application/json' --data @/tmp/vo-seg.json -o "$4"
echo "$4 → $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$4")s"
