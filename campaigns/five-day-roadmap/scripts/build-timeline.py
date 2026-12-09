#!/usr/bin/env python3
"""
Builds config/timeline.json — the single clock of the ad — from the VO word times (config/vo-words.json, measured
on the final VO edit) + VO_OFFSET. Every station, camera move, reveal, caption and music/SFX cue is anchored to a
spoken word here, so a new VO take only needs this script to be re-run (scenes and audio/score.py read the JSON).
"""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = os.path.join(ROOT, 'src/campaigns/five-day-roadmap/config')
VO_OFFSET = 0.30
DURATION = 28.0
FPS = 60

words = [[w, round(a + VO_OFFSET, 3), round(b + VO_OFFSET, 3)] for w, a, b in json.load(open(os.path.join(CFG, 'vo-words.json')))]
toks = [w for w, _, _ in words]
def at(w, n=0):
    """start of the n-th word whose text (without punctuation) is w"""
    hits = [x for x in words if x[0].rstrip('.،؟') == w]
    return hits[n][1]
def end(w, n=0):
    hits = [x for x in words if x[0].rstrip('.،؟') == w]
    return hits[n][2]

# ---- captions: one cue per spoken clause (word counts follow the script) ----
GROUPS = [4, 6, 5, 7, 4, 4, 4, 7, 5, 4, 3, 4]
assert sum(GROUPS) == len(words), (sum(GROUPS), len(words))
captions, i = [], 0
for n in GROUPS:
    g = words[i:i + n]; i += n
    text = ' '.join(w for w, _, _ in g).replace('بالـ ', 'بالـ')
    captions.append([text, g[0][1], g[-1][2]])

# ---- the journey: camera arrivals are tied to the words that name each station ----
T = {}
T['hook'] = {'line': [0.0, 0.75], 'five': 0.45, 'unit': 0.85, 'sub': 2.2, 'days': [at('خمسة'), at('خمسة') + 0.42], 'leave': 3.86}
T['cam'] = [
    # [time, focus key] — the camera eases between keys and dwells on each
    [0.0, 'hook'], [3.86, 'hook'], [4.5, 's1'],
    [7.42, 's1'], [7.95, 's1b'],
    [at('تقسّم') - 0.3, 's1b'], [at('تقسّم') + 0.2, 's2'],
    [at('وتضبط') - 0.12, 's2'], [at('وتضبط') + 0.3, 's3'],
    [at('وتتعلّم') - 0.12, 's3'], [at('وتتعلّم') + 0.3, 's4'],
    [at('وفي') - 0.2, 's4'], [at('وفي') + 0.38, 's5'],
    [end('متكاملة') - 0.45, 's5'], [at('نبدأ') + 0.15, 'map'],
]
# node i becomes Active on arrival and Completed when the camera leaves (day 5 completes on «متكاملة»)
T['nodes'] = [
    {'active': 4.3, 'done': 10.05},
    {'active': at('تقسّم') - 0.05, 'done': at('وتضبط') - 0.05},
    {'active': at('وتضبط') + 0.1, 'done': at('وتتعلّم') - 0.05},
    {'active': at('وتتعلّم') + 0.1, 'done': at('وفي') - 0.1},
    {'active': at('وفي') + 0.2, 'done': at('متكاملة') + 0.1},
]
T['day1'] = {'type': 4.95, 'cps': 34, 'rings': 6.35, 'ip': at('عناوين') - 0.05, 'split': at('وتقسيم'), 'ranges': at('الشبكات', 1) - 0.1}
T['day2'] = {'switches': at('تقسّم') - 0.05, 'vlans': at('الشبكة') - 0.05, 'trunk': at('VLANs') - 0.1, 'packet': at('VLANs') + 0.15}
T['day3'] = {'svi': at('وتضبط') + 0.15, 'route': at('التوجيه'), 'ospf': at('OSPF') - 0.1, 'full': end('OSPF') - 0.15}
T['day4'] = {'tri': at('وتتعلّم') + 0.15, 'root': at('كيف'), 'block': at('تحمي'), 'guard': at('شبكتك') - 0.05}
T['day5'] = {'title': at('وفي') + 0.25, 'core': at('تجمع') - 0.05, 'dist': at('اللي') - 0.05, 'access': end('تعلّمته') - 0.1,
             'pcs': at('وتبني') + 0.15, 'packets': at('مؤسسات') - 0.05, 'complete': at('متكاملة') + 0.1}
T['end'] = {'map': at('متكاملة') + 0.25, 'fade': at('نبدأ') - 0.1, 'logo': at('نبدأ') + 0.05, 'name': at('نبدأ') + 0.3, 'date': at('13') - 0.1,
            'price': at('ديسمبر') + 0.2, 'offers': at('احجز') + 0.1, 'cta': at('مقعدك'), 'press': at('الحين') + 0.05,
            'url': at('وابدأ'), 'sign': at('إترا')}

scenes = {
    'hook': [0.0, 4.5], 'day01': [4.3, at('تقسّم') + 0.2], 'day02': [at('تقسّم') - 0.3, at('وتضبط') + 0.3],
    'day03': [at('وتضبط') - 0.12, at('وتتعلّم') + 0.3], 'day04': [at('وتتعلّم') - 0.12, at('وفي') + 0.38],
    'day05': [at('وفي') - 0.2, at('نبدأ') + 0.15], 'endcard': [at('متكاملة') + 0.25, DURATION],
}
tl = {'fps': FPS, 'duration': DURATION, 'voOffset': VO_OFFSET, 'voFile': 'audio/voiceover/vo-lama-final.wav',
      'scenes': {k: [round(a, 3), round(b, 3)] for k, (a, b) in scenes.items()},
      **{k: v for k, v in T.items()}, 'words': words, 'captions': captions,
      'music': {'bpm': 112, 'key': 'F', 'note': 'new score: progressive layers per station, success lift on day 5'}}
def rnd(o):
    if isinstance(o, float): return round(o, 3)
    if isinstance(o, list): return [rnd(x) for x in o]
    if isinstance(o, dict): return {k: rnd(v) for k, v in o.items()}
    return o
json.dump(rnd(tl), open(os.path.join(CFG, 'timeline.json'), 'w'), ensure_ascii=False, indent=1)
print('timeline.json', DURATION, 's;', len(captions), 'captions; VO ends', words[-1][2])
for c in captions: print(f'  {c[1]:6.2f}-{c[2]:6.2f}  {c[0]}')
