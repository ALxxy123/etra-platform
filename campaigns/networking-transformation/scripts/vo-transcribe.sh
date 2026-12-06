#!/usr/bin/env bash
# Scribe transcript with word timestamps: verifies the take word-for-word and gives the timeline its word times.
set -euo pipefail
IN=$1; OUT=$2
curl -sS -f -X POST https://api.elevenlabs.io/v1/speech-to-text \
  -H "xi-api-key: ${ELEVENLABS_API_KEY:-proxy-injected}" \
  -F model_id=scribe_v1 -F language_code=ara -F timestamps_granularity=word -F tag_audio_events=false \
  -F "file=@${IN}" -o "$OUT"
