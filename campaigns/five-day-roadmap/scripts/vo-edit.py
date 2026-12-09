#!/usr/bin/env python3
"""
Builds the final voiceover from the chosen take: seed 59 for every word except the last, and «إترا» from the
regenerated closing sentence end-b, where the brand name is pronounced cleanly (seed 59 merged it with «مع»). Only the silences between phrases are shortened — the speech
itself is untouched (no time-stretch). Word times are remapped into config/vo-words.json for the timeline.
"""
import json, os, subprocess, numpy as np
from scipy.io import wavfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VO = os.path.join(ROOT, 'public/audio/voiceover'); SR = 48000
def load(mp3):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', mp3, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()
def words(js): return [w for w in json.load(open(os.path.join(ROOT, 'docs', js)))['words'] if w['type'] == 'word']
SCRIPT = ("ودّك تدخل مجال الشبكات؟ شوف وش بتبني خلال خمسة أيام. تبدأ بمختبرات سيسكو من متصفحك، وبعدها تتعلّم عناوين الآي بي وتقسيم الشبكات. "
          "تقسّم الشبكة بالـ VLANs، وتضبط التوجيه بالـ OSPF، وتتعلّم كيف تحمي شبكتك. وفي اليوم الخامس، تجمع كل اللي تعلّمته، وتبني شبكة مؤسسات متكاملة بيدك. "
          "نبدأ يوم 13 ديسمبر. احجز مقعدك الحين، وابدأ رحلتك مع إترا.").split()
A, wa = load(f'{VO}/lama-seed59-source.mp3'), words('vo-seed59-transcript.json')
B, wb = load(f'{VO}/end-b-seed59.mp3'), words('vo-end-b-seed59-transcript.json')
# seed 59 runs through «… وابدأ رحلتك مع»; only its last word is replaced by «إترا» from end-b (clean brand name)
chunks = [(A, wa[:-1]), (B, wb[-1:])]
out, mapped, t = [np.zeros(0, np.float32)], [], 0.0
def fade(x, n=int(0.006 * SR)):
    x = x.copy(); r = np.linspace(0, 1, min(n, len(x) // 2)); x[:len(r)] *= r; x[len(x) - len(r):] *= r[::-1]; return x
LEAD = 0.0
for ci, (src, ws) in enumerate(chunks):
    # phrases = runs of words separated by gaps under 0.25s; each phrase is copied whole (with small handles)
    phrases, cur = [], [ws[0]]
    for a, b in zip(ws, ws[1:]):
        if b['start'] - a['end'] > 0.2: phrases.append(cur); cur = [b]
        else: cur.append(b)
    phrases.append(cur)
    for pi, ph in enumerate(phrases):
        s0, s1 = max(0, ph[0]['start'] - 0.05), ph[-1]['end'] + 0.09
        seg = fade(src[int(s0 * SR):int(s1 * SR)])
        if ci or pi:  # gap before this phrase: see below
            prev = (phrases[pi - 1][-1] if pi else chunks[ci - 1][1][-1])['text']
            # sentence end → 0.26s · comma/continuation → 0.16s · «مع … إترا» keeps a short brand beat (0.24s)
            g = 0.24 if prev == 'مع' else 0.26 if prev.endswith(('.', '؟')) else 0.16
            out.append(np.zeros(int((g - 0.14) * SR), np.float32)); t += (g - 0.14)
        for w in ph: mapped.append([w['start'] - s0 + t, w['end'] - s0 + t])
        out.append(seg); t += len(seg) / SR
y = np.concatenate(out + [np.zeros(int(0.3 * SR), np.float32)])
assert len(mapped) == len(SCRIPT), (len(mapped), len(SCRIPT))
wavfile.write(f'{VO}/vo-lama-final.wav', SR, (np.clip(y, -1, 1) * 32767).astype(np.int16))
json.dump([[SCRIPT[i], round(a, 3), round(b, 3)] for i, (a, b) in enumerate(mapped)], open(os.path.join(ROOT, 'src/campaigns/five-day-roadmap/config/vo-words.json'), 'w'), ensure_ascii=False, indent=0)
print(f'vo-lama-final.wav {len(y)/SR:.2f}s · speech ends {mapped[-1][1]:.2f}s · source take was {len(A)/SR:.2f}s')
