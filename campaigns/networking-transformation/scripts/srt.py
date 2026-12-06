#!/usr/bin/env python3
"""Writes the Arabic .srt from timeline.captions (the same cues that are burned into the subtitled masters)."""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tl = json.load(open(os.path.join(ROOT, 'src/campaigns/networking-transformation/config/timeline.json')))
def ts(s): ms = int(round(s * 1000)); return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"
out = sys.argv[1]
with open(out, 'w', encoding='utf-8') as f:
    cues = tl['captions']
    for i, (text, a, b) in enumerate(cues, 1):
        end = b + 0.25 if i == len(cues) else min(b + 0.25, cues[i][1] - 0.09)   # never overlap the next cue
        f.write(f"{i}\n{ts(a - 0.05)} --> {ts(end)}\n{text}\n\n")
print(out)
