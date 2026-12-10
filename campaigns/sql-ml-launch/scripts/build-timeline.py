#!/usr/bin/env python3
"""Builds config/timeline.json — every motion cue is anchored to a word of the final voiceover (vo-words.json)."""
import json, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = os.path.join(ROOT, 'src/campaigns/sql-ml-launch/config')
VO_OFFSET, DURATION, FPS = 0.45, 35.0, 60
W = json.load(open(f'{CFG}/vo-words.json'))
clean = lambda s: re.sub(r'[.،؟?,:]', '', s)
def at(word, n=0):
    hits = [i for i, w in enumerate(W) if clean(w['text']) == word]
    return round(W[hits[n]]['start'] + VO_OFFSET, 3)
def end(word, n=0):
    hits = [i for i, w in enumerate(W) if clean(w['text']) == word]
    return round(W[hits[n]]['end'] + VO_OFFSET, 3)
r = lambda x: round(x, 3)
T = {'duration': DURATION, 'fps': FPS, 'voOffset': VO_OFFSET, 'voEnd': r(W[-1]['end'] + VO_OFFSET)}
# S1 · a single data cell becomes a table
T['s1'] = {'cell': 0.35, 'line1': at('كل'), 'split': at('ذكي'), 'grid': at('تشوفه'), 'line2': at('بدايته'), 'settle': end('البيانات')}
# S2 · tables, relationships, the query and its result
T['s2'] = {'pull': at('لكن') - 0.25, 'v1': at('تستخرج'), 'v2': at('وتربطها'), 'rel': at('وتربطها') + 0.1, 'v3': at('وتستفيد'),
           'editor': at('منها'), 'sql': at('SQL'), 'run': at('SQL') + 0.45, 'rows': at('SQL') + 0.8}
# S3 · raw result → cleaned → engineered → points
T['s3'] = {'result': at('ومن') - 0.1, 'raw': at('تحول'), 'null': at('الخام'), 'clean': at('بيانات'), 'ready': at('تستفيد'),
           'feature': at('تقدر'), 'points': at('بناء'), 'cloud': at('النماذج')}
# S4 · the model, then the whole journey
T['s4'] = {'move': at('رحلة') - 0.3, 'db': at('قاعدة'), 'split': at('من', 1), 'sql': at('وتوصلك'), 'fit': at('إلى', 1), 'ml': at('تعلم'),
           'eval': at('آلي'), 'pull': at('تعلم') + 0.25, 'line': at('بتطبيق'), 'drop': end('عملي') + 0.15}
# S5 · official reveal (after the inserted silence)
T['s5'] = {'collapse': end('عملي') + 0.2, 'presents': at('إترا'), 'new': at('الجديد'), 'title': at('من', 2), 'sub': at('قاعدة', 1),
           'logo': at('نموذج', 2), 'sweep': at('آلي', 1)}
# S6 · end card
T['s6'] = {'card': at('ابدأ') - 0.55, 'name': at('ابدأ') - 0.4, 'rows': at('رحلتك'), 'price': at('عالم'), 'offers': at('وتعلم'),
           'cta': at('الآلة'), 'press': at('سجل'), 'url': at('الحين'), 'sign': r(W[-1]['end'] + VO_OFFSET + 0.25)}
T['scenes'] = {'s1': [0, T['s2']['pull']], 's2': [T['s2']['pull'], T['s3']['result']], 's3': [T['s3']['result'], T['s4']['move']],
               's4': [T['s4']['move'], T['s5']['collapse']], 's5': [T['s5']['collapse'], T['s6']['card']], 's6': [T['s6']['card'], DURATION]}
T['words'] = [{'text': w['text'], 'start': r(w['start'] + VO_OFFSET), 'end': r(w['end'] + VO_OFFSET)} for w in W]
# captions: sentence groups (word counts) — the burned subtitles and the SRT use the same groups
GROUPS = [8, 7, 5, 6, 8, 5, 8, 4, 7, 5, 4, 2]
# caption text comes from the approved script (diacritics, punctuation), one token per transcribed word
SCRIPT = ' '.join(json.load(open(f'{CFG}/campaign.json'))['voice']['script']).split()
assert len(SCRIPT) == len(W), (len(SCRIPT), len(W))
assert sum(GROUPS) == len(W), (sum(GROUPS), len(W))
caps, i = [], 0
for g in GROUPS:
    ws = W[i:i + g]; i += g
    txt = ' '.join(SCRIPT[i - g:i]).replace('الـ SQL', 'الـSQL').rstrip('،:')
    caps.append({'start': r(ws[0]['start'] + VO_OFFSET), 'end': r(ws[-1]['end'] + VO_OFFSET), 'text': txt})
T['captions'] = caps
T['music'] = {'bpm': 96, 'key': 'D'}
json.dump(T, open(f'{CFG}/timeline.json', 'w'), ensure_ascii=False, indent=1)
for k in ('s1', 's2', 's3', 's4', 's5', 's6'): print(k, T[k])
for c in caps: print(c)
