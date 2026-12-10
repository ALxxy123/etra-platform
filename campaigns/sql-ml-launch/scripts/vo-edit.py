#!/usr/bin/env python3
"""
Final voiceover = seed 59, untouched speech. The only edit: a 0.60 s silence is inserted in the natural gap before
«إترا تطلق…» so the music can drop out before the official reveal (the brief's «لحظة صمت قصيرة»). No time-stretch,
no speed change. Word times are shifted accordingly and written to config/vo-words.json.
"""
import json, os, subprocess, numpy as np
from scipy.io import wavfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VO = os.path.join(ROOT, 'public/audio/voiceover'); SR = 48000; GAP = 0.60
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{VO}/lama-seed59-source.mp3', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
x = np.frombuffer(raw, np.float32).copy()
w = [a for a in json.load(open(os.path.join(ROOT, 'docs/vo-seed59-transcript.json')))['words'] if a['type'] == 'word']
k = next(i for i, a in enumerate(w) if a['text'].startswith('إترا') and i > 40)   # first «إترا» = start of the reveal line
cut = (w[k - 1]['end'] + w[k]['start']) / 2
# cut at the quietest 10 ms inside the gap, so the join is click-free
a, b = int(w[k - 1]['end'] * SR), int(w[k]['start'] * SR)
win = int(0.01 * SR); e = [np.abs(x[i:i + win]).mean() for i in range(a, max(a + 1, b - win), win // 2)]
ci = a + int(np.argmin(e)) * (win // 2) + win // 2
y = np.concatenate([x[:ci], np.zeros(int(GAP * SR), np.float32), x[ci:]])
fade = int(0.004 * SR); y[:fade] *= np.linspace(0, 1, fade)
wavfile.write(f'{VO}/vo-lama-final.wav', SR, (np.clip(y, -1, 1) * 32767).astype(np.int16))
shift = lambda t: t + (GAP if t * SR >= ci else 0)
json.dump([{'text': a['text'], 'start': round(shift(a['start']), 3), 'end': round(shift(a['end']), 3)} for a in w],
          open(os.path.join(ROOT, 'src/campaigns/sql-ml-launch/config/vo-words.json'), 'w'), ensure_ascii=False, indent=0)
print(f'gap inserted at {ci / SR:.3f}s · final {len(y) / SR:.2f}s · speech ends {shift(w[-1]["end"]):.2f}s')
