#!/usr/bin/env python3
"""
ETRA — FROM HESITATION TO CONFIDENCE: original score, sound design and mixes.

The music tells the same story as the picture, in five movements (all times from config/timeline.json):
  hesitation  0 → 4.9   minimal ambient texture: a low drone, air, a faint heartbeat pulse (D minor colour)
  discovery   4.9 → 10.8  warm electronic pulse: Bb–F–Gm–C, soft plucks, the beat arrives with the lab
  progress    10.8 → 15.4 progressive cinematic rhythm: kick, 16th arpeggio, a hit on every learning stage
  confidence  15.4 → 16.3 uplifting resolution: the first D MAJOR chord of the piece
  action      16.3 → end  light groove on an open D chord, then the ETRA sonic signature (the same five bells
                          as the previous ETRA ads) on the word «إترا»
Ducking: music −12 dB, SFX −6 dB, keyboard −12 dB under the voice.

    python3 src/campaigns/networking-transformation/audio/score.py
      → output/networking-transformation/audio/{music,sfx,vo,mix_full,mix_no_music,mix_no_vo}.wav (pre-master) + cues.json
"""
import json, os, subprocess, sys
import numpy as np
from scipy.io import wavfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'src', 'shared', 'audio'))
from synth import *  # noqa: E402,F401  (SR, add, buf, instruments, SFX, verb, filt, sos …)

CFG = os.path.join(ROOT, 'src', 'campaigns', 'networking-transformation', 'config')
TL = json.load(open(os.path.join(CFG, 'timeline.json')))
CAMP = json.load(open(os.path.join(CFG, 'campaign.json')))
STATES = json.load(open(os.path.join(ROOT, 'public', 'assets', 'etra', 'ui', 'h', 'states.json')))
DUR = TL['duration']; N = int((DUR + 1) * SR); BEAT = 60 / TL['music']['bpm']; BAR = BEAT * 4
OUT = os.path.join(ROOT, 'output', 'networking-transformation', 'audio'); os.makedirs(OUT, exist_ok=True)
F, S, P, X = TL['first'], TL['space'], TL['progress'], TL['next']
MOVES = [(0, 4.9, 'hesitation'), (4.9, 10.8, 'discovery'), (10.8, 15.4, 'progress'), (15.4, 16.3, 'confidence'), (16.3, 99, 'action')]

# ------------------------------------------------------------------ extra sound design for this campaign
SFX.update({
    'cursor': lambda c: tone_glide(4200, 4000, .025, .006, .05),
    'bs': lambda c: M(key(.1) * .8, tone_glide(900, 700, .04, .01, .05)),
    'doubt': lambda c: M(swept(.7, .2, .55, .08, int(c[1] * 13) % 91), bell(mtof(74), 1.2, .035)),
    'name': lambda c: M(impact(.28, .8), bell(mtof(62), 2.2, .08), bell(mtof(69), 2.2, .05)),
    'begin': lambda c: M(bell(mtof(81), 1.8, .12), bell(mtof(86), 1.8, .06)),
    'light': lambda c: M(swept(.9, .15, .95, .3, 17, rise=True), glass(.9, 21, .25)),
    'trace': lambda c: M(swept(.75, .45, .95, .18, 23), tone_glide(1400, 2600, .7, .5, .04)),
    'open': lambda c: M(swept(.6, .3, .9, .22, 27), bell(mtof(86), .9, .14), bell(mtof(93), .9, .1)),
    'fold': lambda c: M(swept(.6, .9, .2, .25, 29), tone_glide(700, 220, .5, .2, .12)),
    'land': lambda c: M(tone_glide(160, 60, .35, .12, .6), bell(mtof(74), 1.0, .1)),
    'stage': lambda c: M(tone_glide(110, 52, .34, .1, .55), filt(noise(.05), sos('low', 400)) * .25, bell(mtof(c[2]), 1.4, .12)),
    'layer': lambda c: M(tone_glide(1500, 900, .05, .015, .1), tone_glide(220, 120, .12, .05, .18)),
    'swell': lambda c: M(swept(1.2, .1, .9, .3, 31, rise=True)),
    'wipe': lambda c: M(swept(.75, .25, 1.0, .4, 33), tone_glide(300, 900, .5, .3, .06)),
    'strike': lambda c: filt(noise(.12), sos('bp', (2500, 7000))) * np.exp(-tt(.12) / .05) * .12,
})
KEYS = ('key', 'bs', 'enter', 'data', 'resp', 'click', 'cursor')

def build_cues():
    C = []
    # 01 — hesitation: the cursor ticks, two keys typed and taken back, the doubts, the line, the light
    for k in range(5): C.append(['cursor', k * 1.06])
    for at, ch in F['hesitantKeys']: C.append(['key', at, .35])
    for at in F['backspaces']: C.append(['bs', at])
    for at in F['phrases']: C.append(['doubt', at])
    C += [['name', F['main'][0]], ['begin', F['main'][1]], ['light', F['stretch']], ['trace', S['trace'][0] + .1]]
    # 02 — discovery: the real lab
    C += [['open', S['trace'][1] - .2], ['click', S['click']], ['boot', S['boot'], .55], ['ui', S['ws']]]
    by = {x['name']: x for x in STATES['states']}
    for st in S['steps']:
        cmd = by[f"type{st['state']}"]['inputText']['value']; te = st['t0'] + len(cmd) / st['cps']
        for i in range(len(cmd)): C.append(['key', st['t0'] + (i + .5) * (te - st['t0']) / len(cmd), ((st['state'] * 31 + i) * .618) % 1])
        C += [['enter', te + .1], ['data', te + .12], ['resp', te + .26], ['hl', te + .66]]
    C += [['chip', S['chip']], ['fold', S['morph'][0]], ['land', S['morph'][1] - .05]]
    for at in S['points']: C.append(['tick', at])
    # 03 — progress: five stages, the network assembling
    C += [['hit', P['days']], ['tick', P['hours']]]
    for i, at in enumerate(P['stages']):
        C.append(['stage', at, [62, 65, 69, 72, 74][i]])
        for j in range(4): C.append(['layer', at + .1 + j * .07])
    C += [['swell', P['pullback'][0] - .6], ['flash', P['headline'][0]], ['alive', P['stages'][2] + .3, 3.2]]
    # 04 — action
    C += [['wipe', X['wipe'][0] - .1], ['logo', X['logo']], ['txt', X['title']], ['pop', X['date']], ['pop', X['price']], ['strike', X['strike']],
          ['chip', X['offers'][0]], ['chip', X['offers'][1]], ['pop', X['button']], ['tap', X['press']], ['url', X['url']], ['sting_final', X['signature']]]
    return sorted(C, key=lambda c: c[1])

CUES = build_cues()

def sfx_layer():
    s = buf(N); wet = buf(N); kb = buf(N)
    for cue in CUES:
        name, at = cue[0], cue[1]; a = cue[2] if len(cue) > 2 else None
        pan = float(np.sin(at * 1.7)) * 0.3
        if name in SFX:
            x = SFX[name](cue); add(kb if name in KEYS else s, x, at, pan=pan * (.3 if name == 'key' else 1)); add(wet, x * (.15 if name in KEYS else .5), at)
        elif name == 'boot':
            add(s, chatter(a, 5, 30, .45), at, pan=.25)
        elif name == 'alive':
            add(s, stereo(chatter(a, 9, 10, .3, 2500, 6500)), at)
        elif name == 'sting_final':   # the ETRA sonic signature, identical to the previous ads
            for k, m in enumerate((62, 69, 74, 77, 81)):
                x = bell(mtof(m), 3.2, .4); add(s, x, at + k * .012, pan=-.4 + .2 * k); add(wet, x * 1.3, at + k * .012)
            add(s, impact(.55), at)
        else:
            raise SystemExit(f'unknown sfx {name}')
    return s + 0.45 * verb(wet), kb

# ------------------------------------------------------------------ music
CHORDS = {
    'hesitation': [dict(root=38, v=[50, 53, 57, 64])],                                         # Dm(add9), unresolved
    'discovery': [dict(root=34, v=[50, 53, 57, 62], arp=[62, 65, 69, 74]), dict(root=41, v=[48, 53, 57, 60], arp=[60, 65, 69, 72]),
                  dict(root=43, v=[50, 55, 58, 62], arp=[62, 67, 70, 74]), dict(root=36, v=[48, 52, 55, 60], arp=[60, 64, 67, 72])],
    'progress': [dict(root=34, v=[50, 53, 57, 62], arp=[62, 65, 69, 74]), dict(root=36, v=[48, 52, 55, 64], arp=[64, 67, 72, 76]),
                 dict(root=38, v=[50, 53, 57, 62], arp=[62, 65, 69, 74]), dict(root=41, v=[53, 57, 60, 65], arp=[65, 69, 72, 77])],
    'action': [dict(root=38, v=[50, 57, 62, 64], arp=[62, 64, 69, 74]), dict(root=43, v=[50, 55, 57, 62], arp=[62, 67, 69, 74])],   # open D (no third) → Gsus2
}
LV = {
    'hesitation': dict(pad=.32, plk=0, p16=0, kick=0, clap=0, hat=0, bass=0, br=.18),
    'discovery':  dict(pad=.5, plk=.4, p16=0, kick=.45, clap=0, hat=.22, bass=.5, br=.42),
    'progress':   dict(pad=.6, plk=.55, p16=1, kick=.85, clap=.32, hat=.5, bass=.8, br=.6),
    'confidence': dict(pad=0, plk=0, p16=0, kick=0, clap=0, hat=.2, bass=0, br=.7),
    'action':     dict(pad=.55, plk=.32, p16=0, kick=.45, clap=0, hat=.22, bass=.55, br=.55),
}
def move_at(t):
    for a, b, n in MOVES:
        if a <= t < b: return n
    return 'action'

def music_layer():
    m = buf(N); wet = buf(N); pb = buf(N); kicks = []
    end_at = X['signature'] + .1
    t = 0.0; idx = {k: 0 for k in CHORDS}
    # hesitation: a drone + air + a faint heartbeat (two soft sub pulses per bar)
    d = 5.6
    for mi in (38, 45, 50, 57, 64):
        x = pad(mtof(mi), d, .15, .3 if mi < 50 else .18) * env(int(d * SR), 1.4, 1.2); add(pb, x, 0); add(wet, x * .5, 0)
    add(m, stereo(filt(noise(d), sos('bp', (1500, 6000))) * env(int(d * SR), 1.5, 1.0) * .02), 0)
    for k in range(int(4.8 / BAR) + 1):
        for o in (0, BEAT * .55):
            at = .6 + k * BAR + o
            if at < 4.7: add(m, tone_glide(70, 46, .3, .1, .22 if o == 0 else .13), at)
    # bars from the lab onward, aligned to the beat grid starting where the lab opens
    start = S['trace'][1] - BEAT; nb = int(np.ceil((end_at - start) / BAR))
    for bi in range(nb):
        t0 = start + bi * BAR; mv = move_at(t0 + .01)
        if mv in ('confidence', 'hesitation'): continue
        ch = CHORDS[mv][idx[mv] % len(CHORDS[mv])]; idx[mv] += 1
        for s16 in range(16):
            ts = t0 + s16 * BEAT / 4
            if ts >= end_at: break
            mvs = move_at(ts + .001)
            if mvs != mv: break
            l = LV[mv]
            if s16 % 8 == 0:
                dd = min(BAR / 2 + .9, end_at - ts + .4)
                for mi in ch['v']:
                    x = pad(mtof(mi), dd, l['br'], l['pad'] * .34) * env(int(dd * SR), .25, .7); add(pb, x, ts); add(wet, x * .4, ts)
            if l['plk'] > 0 and (l['p16'] or s16 % 2 == 0):
                note = ch['arp'][(s16 if l['p16'] else s16 // 2) % 4] + (0 if l['p16'] else 12)
                x = pluck(mtof(note), .3, l['plk'] * (.4 if l['p16'] else .48), l['br'])
                add(m, x, ts, pan=-.35 if s16 % 2 else .35); add(m, x * .22, ts + BEAT * .75, pan=.35); add(wet, x * .3, ts)
            kick_on = l['kick'] > 0 and (mv != 'discovery' or ts >= S['ws'])
            if s16 % 4 == 0 and kick_on and (l['p16'] or s16 % 8 == 0): add(m, kick(l['kick']), ts); kicks.append(ts)
            if s16 in (4, 12) and l['clap'] > 0 and ts >= P['stages'][1]: c = clap(l['clap']); add(m, c, ts); add(wet, c * .6, ts)
            if l['hat'] > 0 and (s16 % 4 == 2 or (l['p16'] and s16 % 2 == 1)): add(m, hat(l['hat'] * (1 if s16 % 4 == 2 else .5)), ts, pan=.3)
            if l['bass'] > 0:
                if l['p16'] and s16 % 2 == 0: add(m, bass(mtof(ch['root']), BEAT / 2 * .9, l['bass'] * (1 if s16 % 4 == 0 else .7)), ts)
                elif not l['p16'] and s16 % 8 == 0: add(m, bass(mtof(ch['root']), BEAT * 1.9, l['bass']), ts)
    # confidence: the first D major of the piece, wide and bright, under the full network
    c0, c1 = MOVES[3][0], MOVES[3][1]; dd = c1 - c0 + 1.4
    for mi in (38, 50, 54, 57, 62, 66, 69, 74):
        x = pad(mtof(mi), dd, .75, .42) * env(int(dd * SR), .08, 1.2, 3.0); add(pb, x, c0); add(wet, x * .6, c0)
    for k, mi in enumerate((74, 78, 81, 86)): add(m, bell(mtof(mi), 1.8, .16), c0 + k * .09, pan=-.3 + .2 * k)
    add(m, bass(mtof(38), 1.4, .7), c0)
    # risers into the lab, into the resolution and into the brand
    for at, d2 in ((S['trace'][0] - .3, .8), (c0 - 1.1, 1.1), (X['wipe'][0] - .7, .75)):
        x = swept(d2, .05, .95, .28, int(at * 10), rise=True); add(m, stereo(x), at); add(wet, stereo(x) * .5, at)
    # tail: an open D under the signature
    dd = DUR - end_at + .5
    for mi in (38, 50, 57, 62, 69):
        x = pad(mtof(mi), dd, .55, .4) * env(int(dd * SR), .05, dd - .3, 3.0); add(pb, x, end_at); add(wet, x * .5, end_at)
    m = m + filt(pb, sos('high', 120)) + .28 * filt(verb(wet), sos('high', 150)); m = filt(m, sos('high', 28))
    pump = np.ones(N)
    for k in kicks:
        i = int(k * SR); n = min(int(.22 * SR), N - i)
        if n > 0: pump[i:i + n] = np.minimum(pump[i:i + n], 1 - .3 * np.exp(-np.arange(n) / SR / .07))
    return m * pump

# ------------------------------------------------------------------ voice + mixes
VO_CHAIN = ('aresample=48000:resampler=soxr,highpass=f=80,equalizer=f=250:t=q:w=1:g=-1.5,equalizer=f=4200:t=q:w=1.2:g=1.8,'
            'acompressor=threshold=-22dB:ratio=2.4:attack=6:release=140:makeup=2,afade=t=in:d=0.02')
def vo_layer():
    src = os.path.join(ROOT, 'public', 'audio', 'voiceover', CAMP['voice']['take'])
    wav = os.path.join(ROOT, 'public', TL['voFile'])
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-af', VO_CHAIN, '-c:a', 'pcm_s24le', wav], check=True)
    sr, x = wavfile.read(wav); assert sr == SR
    x = x.astype(np.float64) / (np.iinfo(x.dtype).max if np.issubdtype(x.dtype, np.integer) else 1)
    if x.ndim == 2: x = x.mean(axis=1)
    v = buf(N); add(v, x, TL['voOffset']); return v

def duck_curve(v, depth_db):
    e = np.convolve(np.abs(v).mean(axis=0), np.ones(2400) / 2400, mode='same')
    target = np.where(e > 0.01, 10 ** (depth_db / 20), 1.0)[::48]
    out = np.empty_like(target); g = 1.0; a, r = np.exp(-48 / (.08 * SR)), np.exp(-48 / (.45 * SR))
    for i, x in enumerate(target):
        c = a if x < g else r; g = c * g + (1 - c) * x; out[i] = g
    return np.repeat(out, 48)[:N]

def write(name, x):
    x = x[:, :int(DUR * SR)].copy(); f = int(.01 * SR); x[:, -f:] *= np.linspace(1, 0, f)
    wavfile.write(os.path.join(OUT, name), SR, np.clip(x, -1, 1).T.astype(np.float32))
def soft(x, c=.94): return c * np.tanh(x / c)

if __name__ == '__main__':
    music = music_layer(); sfx, keys = sfx_layer(); vo = vo_layer()
    duck = duck_curve(vo, -12.0); duck_s = duck_curve(vo, -6.0); duck_k = duck_curve(vo, -12.0)
    hp = sos('high', 28)
    write('music.wav', music * .5); write('sfx.wav', (sfx + keys) * .5); write('vo.wav', vo)
    write('mix_full.wav', soft(filt(music * .42 * duck + sfx * .5 * duck_s + keys * .5 * duck_k + vo, hp)))
    write('mix_no_music.wav', soft(filt(sfx * .5 * duck_s + keys * .5 * duck_k + vo, hp)))
    write('mix_no_vo.wav', soft(filt(music * .5 + (sfx + keys) * .55, hp)))
    json.dump({'sfx': CUES}, open(os.path.join(OUT, 'cues.json'), 'w'))
    print(f"audio → {OUT} | cues: {len(CUES)}")
