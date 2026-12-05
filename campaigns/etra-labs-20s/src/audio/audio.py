#!/usr/bin/env python3
"""
ETRA — Labs 20s: original score, sound design and the four mixes.

Everything is synthesised here (no samples, no library music), so the soundtrack is
original and needs no licence. All timing comes from src/config/timeline.json — the
same file the Remotion scenes read — so every keystroke, link, packet and hit lands
on its frame.

    python3 src/audio/audio.py   → output/audio/{music,sfx,vo,mix_full,mix_no_music,mix_no_vo}.wav (raw, pre-master)
"""
import json, os, sys
import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 48000
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TLJ = json.load(open(os.path.join(ROOT, 'src', 'config', 'timeline.json')))
STATES = json.load(open(os.path.join(ROOT, 'public', 'ui', 'h', 'states.json')))
DUR = TLJ['duration']; N = int((DUR + 1) * SR); BEAT = 60 / TLJ['music']['bpm']
OUT = os.path.join(ROOT, 'output', 'audio'); os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(29)

# ------------------------------------------------------------------ utils
def buf(): return np.zeros((2, N))
def tt(d): return np.arange(int(d * SR)) / SR
def mtof(m): return 440.0 * 2 ** ((m - 69) / 12)
def noise(d): return rng.standard_normal(int(d * SR))
def sos(kind, f, order=2):
    return signal.butter(order, f, btype={'bp': 'band', 'low': 'low', 'high': 'high'}[kind], fs=SR, output='sos')
def filt(x, s): return signal.sosfilt(s, x, axis=-1)

def add(dst, x, t, gain=1.0, pan=0.0):
    i = int(round(t * SR))
    if i >= N: return
    if x.ndim == 1:
        x = np.vstack([x * np.cos((pan + 1) * np.pi / 4) * 1.4142, x * np.sin((pan + 1) * np.pi / 4) * 1.4142])
    x = x.copy(); fi, fo = min(48, x.shape[1]), min(288, x.shape[1])
    x[:, :fi] *= np.linspace(0, 1, fi); x[:, -fo:] *= np.linspace(1, 0, fo)   # de-click every clip
    if i < 0: x = x[:, -i:]; i = 0
    j = min(N, i + x.shape[1]); dst[:, i:j] += gain * x[:, :j - i]

def env(n, a, r, curve=4.0):
    t = np.arange(n) / SR; e = np.clip(t / max(a, 1e-4), 0, 1) ** 1.3
    rs = n / SR - r
    return e * np.where(t > rs, np.exp(-curve * (t - rs) / max(r, 1e-3)), 1)

def ir(seconds, bright, seed):
    g = np.random.default_rng(seed); n = int(seconds * SR); t = np.arange(n) / SR
    x = g.standard_normal((2, n)) * np.exp(-6.9 * t / seconds)
    x = filt(x, sos('low', 2500 + 6000 * bright, 1))
    return x / np.sqrt((x ** 2).sum(axis=1, keepdims=True))
IR = ir(2.2, 0.55, 3)
def verb(x): return np.vstack([signal.fftconvolve(x[c], IR[c])[:x.shape[1]] for c in range(2)])


# ------------------------------------------------------------------ instruments
def marimba(f, d=0.6, g=1.0):
    t = tt(d)
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.28) + 0.35 * np.sin(2 * np.pi * f * 4 * t) * np.exp(-t / 0.05) + 0.12 * np.sin(2 * np.pi * f * 10 * t) * np.exp(-t / 0.012)
    return x * 0.45 * g

def pluck(f, d=0.5, g=1.0, bright=1.0):
    t = tt(d)
    return (np.sin(2 * np.pi * f * t) * np.exp(-t / 0.22) + 0.4 * bright * np.sin(4 * np.pi * f * t) * np.exp(-t / 0.08)
            + 0.15 * bright * np.sin(6 * np.pi * f * t) * np.exp(-t / 0.04)) * 0.42 * g

def pad(f, d, bright=0.5, g=1.0):
    t = tt(d); out = np.zeros((2, len(t)))
    for k, c in enumerate((-8, 0, 8)):
        ff = f * 2 ** (c / 1200); x = np.zeros(len(t)); ph = rng.uniform(0, 6.28, 12)
        for h in range(1, 11):
            if ff * h > 8000: break
            x += (1 / h) * np.exp(-(h - 1) * (1.2 - bright)) * np.sin(2 * np.pi * ff * h * t + ph[h])
        pan = (k - 1) * 0.7
        out[0] += x * np.cos((pan + 1) * np.pi / 4); out[1] += x * np.sin((pan + 1) * np.pi / 4)
    return out / 6 * g

def bass(f, d, g=1.0):
    t = tt(d)
    x = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t) + 0.12 * np.sign(np.sin(2 * np.pi * f * t)) * np.exp(-t / 0.05)
    return x * env(len(t), 0.005, min(0.12, d * 0.5)) * 0.5 * g

def kick(g=1.0):
    t = tt(0.45); f = 50 + 110 * np.exp(-t / 0.03)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.22)
    x[:400] += filt(noise(400 / SR), sos('high', 3000))[:400] * np.linspace(.3, 0, 400)
    return x * g

def clap(g=1.0):
    d = 0.3; t = tt(d); x = filt(noise(d), sos('bp', (900, 3000)))
    e = sum(np.where(t >= o, np.exp(-(t - o) / (0.01 if o < .02 else 0.09)), 0) for o in (0, .01, .021))
    return x * e * 0.3 * g

def snap_perc(g=1.0):
    d = 0.12; t = tt(d)
    return (filt(noise(d), sos('bp', (1800, 5000))) * np.exp(-t / 0.012) * 0.5 + np.sin(2 * np.pi * 1700 * t) * np.exp(-t / 0.01) * 0.2) * g

def hat(g=1.0, open_=False):
    d = 0.2 if open_ else 0.07
    return filt(noise(d), sos('high', 8000)) * np.exp(-tt(d) / (0.06 if open_ else 0.018)) * 0.2 * g

def shaker(g=1.0):
    d = 0.09; return filt(noise(d), sos('bp', (5000, 11000))) * env(int(d * SR), 0.03, 0.05) * 0.12 * g

def bell(f, d=1.5, g=1.0):
    t = tt(d); mod = 1.8 * np.exp(-t / .5) * np.sin(2 * np.pi * f * 3.5 * t)
    return np.sin(2 * np.pi * f * t + mod) * np.exp(-t / (d * .3)) * 0.35 * g



# ------------------------------------------------------------------ sound design
def tone_glide(f0, f1, d, decay, g, shape='exp'):
    t = tt(d); f = f0 * (f1 / f0) ** (t / d) if shape == 'exp' else f0 + (f1 - f0) * t / d
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / decay) * g

def swept(d, lo, hi, gain, seed, rise=False):
    g = np.random.default_rng(seed); n = int(d * SR); base = g.standard_normal(n); u = np.arange(n) / n
    bands = [(150, 400), (300, 800), (600, 1500), (1200, 3000), (2500, 6000), (5000, 11000)]
    pos = (lo + (hi - lo) * (u ** 1.5 if rise else np.sin(np.pi * u))) * (len(bands) - 1)
    x = sum(filt(base, sos('bp', b)) * np.clip(1 - np.abs(pos - i), 0, 1) for i, b in enumerate(bands))
    return x * (u ** 3 if rise else np.sin(np.pi * u) ** 2) * gain

def impact(g=1.0, deep=1.0):
    t = tt(1.6); f = (70 - 38 * (1 - np.exp(-t / .2))) * deep
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .45) + filt(noise(1.6), sos('low', 400)) * np.exp(-t / .08) * .8) * g

def key(v):  # a real keyboard: plastic click + key-bed thock, every press slightly different
    d = 0.07; t = tt(d); v = 0.5 if v is None else v
    clk = filt(noise(d), sos('bp', (2200 + 2500 * v, 7500))) * np.exp(-t / 0.004) * (0.32 + 0.12 * v)
    th = np.sin(2 * np.pi * np.cumsum(170 + 70 * v - 60 * t / d) / SR) * np.exp(-t / 0.018) * 0.22
    return clk + th

def glass(d, seed, g=1.0):
    gg = np.random.default_rng(seed); t = tt(d); x = np.zeros(len(t))
    for _ in range(36):
        o = gg.uniform(0, d * .5); f0 = gg.uniform(2500, 9000); i = int(o * SR); n = len(t) - i
        x[i:] += np.sin(2 * np.pi * f0 * t[:n]) * np.exp(-t[:n] / gg.uniform(.02, .12)) * gg.uniform(.05, .2)
    x += filt(noise(d), sos('high', 3000)) * np.exp(-t / .12) * .5
    return x * g

def hum(d, g=1.0):
    t = tt(d); x = filt(noise(d), sos('low', 500)) * .35 + .5 * np.sin(2 * np.pi * 100 * t) + .25 * np.sin(2 * np.pi * 150 * t) + .08 * np.sin(2 * np.pi * 1240 * t)
    return x * env(len(t), .5, .6) * g

def chatter(d, seed, rate=28, g=1.0, lo=1500, hi=4500):
    gg = np.random.default_rng(seed); x = np.zeros(int(d * SR))
    for k in range(int(d * rate)):
        i = int(gg.uniform(0, d) * SR); b = tone_glide(gg.uniform(lo, hi), gg.uniform(lo, hi), .025, .008, gg.uniform(.05, .16))
        j = min(len(x), i + len(b)); x[i:j] += b[:j - i]
    return x * g

def stereo(x, w=.4):
    d = int(.011 * SR); return np.vstack([x, np.concatenate([np.zeros(d), x[:-d]]) * (1 - w) + x * w])

def M(*xs):  # sum clips of different lengths
    n = max(len(x) for x in xs); out = np.zeros(n)
    for x in xs: out[:len(x)] += x
    return out

SFX = {
    'key': lambda c: key(c[2] if len(c) > 2 else None),
    'enter': lambda c: M(key(.15) * 1.3, tone_glide(120, 70, .1, .03, .3)),
    'click': lambda c: np.concatenate([tone_glide(2600, 2200, .012, .003, .35), np.zeros(int(.045 * SR)), tone_glide(2100, 1900, .012, .003, .22)]),
    'blip_toy': lambda c: (np.sign(np.sin(2 * np.pi * 620 * tt(.12))) * .5 + np.sin(2 * np.pi * 930 * tt(.12))) * np.exp(-tt(.12) / .05) * .12,
    'crack': lambda c: sum(np.pad(filt(noise(.01), sos('high', 2500)) * np.exp(-tt(.01) / .002), (int(o * SR), int((.45 - o) * SR))) * a for o, a in zip(np.random.default_rng(4).uniform(0, .4, 30), np.random.default_rng(5).uniform(.2, .7, 30))),
    'led': lambda c: bell(mtof(96), .4, .28),
    'data': lambda c: swept(.16, .4, .98, .22, 61),
    'resp': lambda c: tone_glide(1100, 1500, .07, .025, .14),
    'hl': lambda c: sum(bell(mtof(m), .7, .12) for m in (93, 98)),
    'full': lambda c: np.concatenate([bell(mtof(86), .11, .4), bell(mtof(93), .9, .45)]),
    'beep': lambda c: np.sin(2 * np.pi * 1880 * tt(.06)) * np.exp(-tt(.06) / .025) * .26,
    'grading': lambda c: swept(.42, .3, .8, .14, 71),
    'success': lambda c: np.concatenate([bell(mtof(81), .09, .45), bell(mtof(86), .09, .45), bell(mtof(93), 1.0, .5)]),
    'ui': lambda c: np.concatenate([bell(mtof(86), .1, .4), bell(mtof(93), .55, .4)]),
    'dot': lambda c: M(tone_glide(700, 1500, .12, .06, .3), sum(bell(mtof(m), .12, .1) for m in (98, 105))),
    'pop3d': lambda c: M(tone_glide(850, 330, .09, .03, .35), tone_glide(150, 70, .06, .03, .25)),
    'pc': lambda c: tone_glide(1500, 900, .05, .015, .14),
    'paint': lambda c: swept(.5, .3, .9, .25, 81),
    'route': lambda c: M(swept(.9, .2, .8, .28, 82), np.concatenate([np.zeros(int(.2 * SR)), chatter(.6, 3, 18, .5)])),
    'hello': lambda c: np.concatenate([bell(mtof(88), .1, .2), bell(mtof(88), .5, .16)]),
    'block': lambda c: M(tone_glide(220, 110, .18, .06, .5), np.sign(np.sin(2 * np.pi * 90 * tt(.16))) * np.exp(-tt(.16) / .07) * .12),
    'error': lambda c: np.sign(np.sin(2 * np.pi * 110 * tt(.34))) * (0.6 + 0.4 * np.sign(np.sin(2 * np.pi * 9 * tt(.34)))) * np.exp(-tt(.34) / .2) * .1,
    'fix': lambda c: np.concatenate([bell(mtof(84), .09, .4), bell(mtof(91), .8, .42)]),
    'chip': lambda c: tone_glide(1300, 700, .07, .02, .28),
    'hit': lambda c: M(impact(.4, 1.1), bell(mtof(74), 1.2, .25)),
    'tick': lambda c: tone_glide(3200, 3000, .04, .008, .26),
    'thud': lambda c: M(tone_glide(110, 52, .34, .1, .7), filt(noise(.05), sos('low', 400)) * .3),
    'impact_soft': lambda c: impact(.45, .9),
    'whoosh_in': lambda c: swept(.9, .1, .85, .5, 9, rise=True),
    'txt': lambda c: swept(.32, .45, .85, .12, int(c[1] * 10) % 97),
    'url': lambda c: M(tone_glide(900, 320, .09, .03, .4), swept(.6, .7, 1.0, .12, 13)),
    'flash': lambda c: M(swept(.5, .6, 1.0, .25, 14), sum(bell(mtof(m), .4, .1) for m in (93, 98))),
    'logo': lambda c: sum(bell(mtof(m), 1.8, .14) for m in (86, 93, 98, 102)),
    'emerge': lambda c: swept(.7, .2, .9, .35, 91, rise=True),
    'whoosh_soft': lambda c: swept(.5, .35, .9, .3, 6 + int(c[1] * 7) % 50),
}

SFX.update({
    'pulse': lambda c: M(np.sin(2 * np.pi * 880 * tt(.09)) * np.exp(-tt(.09) / .03) * .08, filt(noise(.03), sos('bp', (3000, 8000))) * np.exp(-tt(.03) / .006) * .05),
    'term': lambda c: tone_glide(2400 + 600 * (c[2] if len(c) > 2 else .5), 2000, .06, .02, .07),
    'connect': lambda c: M(tone_glide(1200 + 500 * (c[2] if len(c) > 2 else .5), 1700, .09, .04, .1), bell(mtof(98), .25, .05)),
    'disconnect': lambda c: M(tone_glide(620, 140, .42, .18, .4), filt(noise(.3), sos('bp', (400, 2500))) * np.exp(-tt(.3) / .06) * .25, np.concatenate([np.zeros(int(.08 * SR)), tone_glide(300, 90, .3, .12, .25)])),
    'impact': lambda c: M(impact(.75, .85), sum(bell(mtof(m), 1.6, .07) for m in (62, 69))),
    'pop': lambda c: tone_glide(900, 330, .09, .03, .4),
    'tap': lambda c: M(tone_glide(1500, 1000, .07, .012, .35), np.pad(filt(noise(.01), sos('bp', (2500, 7000))) * .22, (0, int(.06 * SR)))),
    'boom': lambda c: M(impact(.85, .7), sum(bell(mtof(m), 2.4, .06) for m in (50, 57, 62))),
    'reveal': lambda c: M(swept(.7, .3, .95, .3, 44), sum(bell(mtof(m), 1.4, .08) for m in (86, 93))),
})
KEYS = ('key', 'enter', 'data', 'resp', 'click', 'beep')   # the typing layer gets its own, deeper ducking so it never masks the voice
def sfx_layer():
    s = buf(); wet = buf(); kb = buf()
    for cue in TL['sfx']:
        name, at = cue[0], cue[1]; a = cue[2] if len(cue) > 2 else None
        pan = float(np.sin(at * 1.7)) * 0.3
        if name in SFX:
            x = SFX[name](cue); add(kb if name in KEYS else s, x, at, pan=pan * (.3 if name == 'key' else 1)); add(wet, x * (.15 if name == 'key' else .5), at)
        elif name == 'room':
            d = a; add(s, filt(noise(d), sos('low', 700)) * env(int(d * SR), .5, .3) * .03, at)
        elif name == 'drag':
            d = a; n = filt(noise(d), sos('bp', (700, 2200))) * (0.6 + 0.4 * np.sin(2 * np.pi * 7 * tt(d))) * env(int(d * SR), .05, .1) * .05; add(s, n, at, pan=.2)
        elif name == 'lag':
            for k, o in enumerate(np.arange(0, .6, .14)):
                add(s, filt(noise(.03), sos('bp', (1500, 5000))) * np.exp(-tt(.03) / .006) * .3 + tone_glide(900 - k * 120, 700 - k * 100, .03, .01, .12)[:int(.03 * SR)], at + o)
        elif name == 'freeze':   # tape stop + digital stall
            d = .55; t = tt(d); f0 = 220 * (1 - .9 * (t / d) ** .7)
            x = sum(np.sin(2 * np.pi * np.cumsum(f0 * r) / SR) for r in (1, 1.5, 2)) * np.exp(-t / .35) * .16
            x += filt(noise(d), sos('bp', (300, 3000))) * np.where((t * 40).astype(int) % 2, 1, .1) * np.exp(-t / .2) * .25
            add(s, x, at); add(s, tone_glide(90, 40, .5, .2, .5), at); add(wet, x * .5, at)
        elif name == 'shatter':
            x = stereo(glass(1.4, 7, 1.1)); add(s, x, at); add(wet, x * .8, at); add(s, impact(.6, 1.0), at)
        elif name == 'boom':
            add(s, impact(1.0, .75), at); add(wet, impact(.4, .75), at); x = sum(bell(mtof(m), 3.0, .12) for m in (62, 69, 74, 81)); add(s, x, at); add(wet, x, at)
        elif name == 'power':
            d = a; x = np.zeros(int(d * SR) + SR)
            for k in range(22):
                o = d * (k / 22) ** .7; i = int(o * SR); b = np.pad(filt(noise(.02), sos('bp', (900, 4000))) * np.exp(-tt(.02) / .004) * .25, (0, int(.03 * SR))) + tone_glide(160, 90, .05, .02, .2)
                x[i:i + len(b)] += b
            add(s, x, at, pan=-.2); add(s, swept(d, .05, .7, .25, 33, rise=True), at)
        elif name == 'hum':
            add(s, stereo(hum(a, .035)), at)
        elif name == 'boot':
            add(s, chatter(a, 5, 30, .55), at, pan=.25)
        elif name == 'scan':
            add(s, swept(a, .3, .7, .14, 41), at)
        elif name == 'alive':
            add(s, stereo(chatter(a, 9, 14, .45, 2500, 6500)), at); add(wet, chatter(a, 9, 14, .3, 2500, 6500), at)
        elif name == 'count':
            d, n = cue[2], cue[3]
            for k in range(int(n)): add(s, SFX['tick'](cue) * .8, at + d * (k / n) ** .6)
        elif name == 'split':
            for k in range(4): add(s, tone_glide(1200 + k * 200, 1000 + k * 180, .05, .015, .25), at + k * .07, pan=-.45 + .3 * k)
            add(s, swept(.4, .4, .9, .2, 52), at)
        elif name == 'riser':
            x = swept(a, .05, .95, .4, 50, rise=True); add(s, x, at); add(wet, x * .5, at)
        elif name == 'sting_final':
            for k, m in enumerate((62, 69, 74, 77, 81)):
                x = bell(mtof(m), 3.2, .4); add(s, x, at + k * .012, pan=-.4 + .2 * k); add(wet, x * 1.3, at + k * .012)
            add(s, impact(.55), at)
        else:
            raise SystemExit(f'unknown sfx {name}')
    return s + 0.45 * verb(wet), kb




# ------------------------------------------------------------------ cue sheet (mirrors the picture; same timeline.json)
def build_cues():
    T = TLJ; C = []
    by = {x['name']: x for x in STATES['states']}
    # hook — terms float in, converge, connect; traffic pulses; one link fails; the question lands
    for i in range(12): C.append(['term', .05 + i * .06, (i * .37) % 1])
    C.append(['whoosh_soft', .85])
    for i in range(12): C.append(['connect', 1.45 + i * .07, (i * .53) % 1])
    for k in range(int((4.0 - 2.0) / (BEAT / 2))): C.append(['pulse', 2.0 + k * BEAT / 2])
    C += [['disconnect', 4.05], ['impact', 5.2], ['whoosh_in', 5.75]]
    # lab — the real commands, key by key
    C += [['reveal', 6.25], ['ui', 6.7]]
    for st in T['lab']['steps']:
        cmd = by[f"type{st['state']}"]['inputText']['value']; te = st['t0'] + len(cmd) / st['cps']
        for i in range(len(cmd)): C.append(['key', st['t0'] + (i + .5) * (te - st['t0']) / len(cmd), ((st['state'] * 31 + i) * .618) % 1])
        C += [['enter', te + .1], ['data', te + .12], ['resp', te + .26], ['hl', te + .62]]
    for k, at in enumerate((9.45, 9.6, 9.73)):
        for i in range(4): C.append(['key', at - .1 + i * .025, ((k * 7 + i) * .618) % 1])
        C.append(['enter', at])
    C += [['connect', T['lab']['ping'], .2], ['connect', T['lab']['ping'] + .12, .6], ['connect', T['lab']['ping'] + .24, .9], ['success', T['lab']['graded']], ['whoosh_soft', 11.85]]
    # build — numbers, three tiers, curriculum, a fault and its fix, everything alive, converge
    B = T['build']
    C += [['hit', B['days']], ['hit', B['hours']]]
    for L in ('core', 'dist', 'access'): C.append(['thud', B[L] + .05])
    for i in range(6): C.append(['pc', B['hosts'] + .06 * i])
    for _, at in T['concepts']: C.append(['chip', at])
    C += [['error', 17.05], ['fix', 17.45], ['riser', 16.85, .9], ['boom', B['converge'] + .3]]
    # cta
    Q = T['cta']
    C += [['reveal', 18.1], ['logo', Q['logo']], ['txt', Q['title']], ['pop', Q['price']], ['chip', Q['student']], ['chip', Q['cashback']], ['pop', Q['button']], ['tap', Q['press']], ['sting_final', Q['signature']]]
    return sorted(C, key=lambda c: c[1])

TL = {'sfx': build_cues()}

# ------------------------------------------------------------------ music: D minor, 116 bpm — calm pulse → progressive build → resolved brand chord
CH = [dict(root=38, v=[50, 53, 57, 62], arp=[62, 65, 69, 74]), dict(root=34, v=[50, 53, 58, 62], arp=[62, 65, 70, 74]),
      dict(root=41, v=[48, 53, 57, 60], arp=[60, 65, 69, 72]), dict(root=36, v=[48, 52, 55, 60], arp=[60, 64, 67, 72])]
LV = {  # pad pluck p16 kick clap hat bass bright
    'intro': dict(pad=.55, plk=.25, p16=0, kick=0, clap=0, hat=.15, bass=.35, br=.35),
    'hook':  dict(pad=.6, plk=.4, p16=0, kick=.45, clap=0, hat=.3, bass=.55, br=.42),
    'break': dict(pad=.35, plk=.15, p16=0, kick=0, clap=0, hat=0, bass=.3, br=.25),
    'drop':  dict(pad=.5, plk=0, p16=0, kick=0, clap=0, hat=0, bass=0, br=.4),
    'lab':   dict(pad=.5, plk=.55, p16=1, kick=.85, clap=.35, hat=.55, bass=.8, br=.58),
    'build': dict(pad=.65, plk=.65, p16=1, kick=.95, clap=.55, hat=.65, bass=.9, br=.7),
    'lift':  dict(pad=.7, plk=.4, p16=1, kick=0, clap=0, hat=.4, bass=.4, br=.75),
    'cta':   dict(pad=.9, plk=.35, p16=0, kick=.55, clap=0, hat=.25, bass=.65, br=.62),
    'end':   dict(pad=0, plk=0, p16=0, kick=0, clap=0, hat=0, bass=0, br=.6),
}
SECTIONS = TLJ['music']['sections']
def sec_at(t):
    for a, b, n in SECTIONS:
        if a <= t < b: return n
    return 'end'
def sec_start(name): return next(a for a, b, n in SECTIONS if n == name)

def music_layer():
    m = buf(); wet = buf(); pb = buf(); kicks = []
    bar = BEAT * 4; end_at = sec_start('end')
    for bi in range(int(np.ceil(DUR / bar))):
        t0 = bi * bar; ch = CH[bi % 4]
        for s16 in range(16):
            ts = t0 + s16 * BEAT / 4
            if ts >= end_at: break
            l = LV[sec_at(ts + .001)]
            if s16 % 8 == 0 and l['pad'] > 0:
                d = min(bar / 2 + .9, end_at - ts + .4)
                for mi in ch['v']:
                    x = pad(mtof(mi), d, l['br'], l['pad'] * .34) * env(int(d * SR), .25, .7); add(pb, x, ts); add(wet, x * .4, ts)
            if l['plk'] > 0 and (l['p16'] or s16 % 2 == 0):
                note = ch['arp'][(s16 if l['p16'] else s16 // 2) % 4] + (0 if l['p16'] else 12)
                x = pluck(mtof(note), .3, l['plk'] * (.42 if l['p16'] else .5), l['br'])
                add(m, x, ts, pan=-.35 if s16 % 2 else .35); add(m, x * .25, ts + BEAT * .75, pan=.35); add(wet, x * .3, ts)
            if s16 % 4 == 0 and l['kick'] > 0: add(m, kick(l['kick']), ts); kicks.append(ts)
            if s16 in (4, 12) and l['clap'] > 0: c = clap(l['clap']); add(m, c, ts); add(wet, c * .6, ts)
            if l['hat'] > 0 and (s16 % 4 == 2 or (l['p16'] and s16 % 2 == 1)): add(m, hat(l['hat'] * (1 if s16 % 4 == 2 else .5), open_=(s16 == 14)), ts, pan=.3)
            if l['bass'] > 0:
                if l['p16'] and s16 % 2 == 0: add(m, bass(mtof(ch['root']), BEAT / 2 * .9, l['bass'] * (1 if s16 % 4 == 0 else .7)), ts)
                elif not l['p16'] and s16 % 8 == 0: add(m, bass(mtof(ch['root']), BEAT * 1.9, l['bass']), ts)
    # risers into the lab and into the brand
    for at, d in ((5.75, .75), (17.0, 1.2)):
        x = swept(d, .05, .95, .3, int(at * 10), rise=True); add(m, stereo(x), at); add(wet, stereo(x) * .5, at)
    # final chord = the brand's sonic signature resolving
    d = DUR - end_at + .5
    for mi in (50, 57, 62, 65, 69, 74):
        x = pad(mtof(mi), d, .62, .5) * env(int(d * SR), .02, d - .3, 3.0); add(pb, x, end_at); add(wet, x * .5, end_at)
    add(m, bass(mtof(38), 2.2, .6), end_at)
    m = m + filt(pb, sos('high', 170)) + .26 * filt(verb(wet), sos('high', 150)); m = filt(m, sos('high', 30))
    pump = np.ones(N)
    for k in kicks:
        i = int(k * SR); n = min(int(.22 * SR), N - i)
        if n > 0: pump[i:i + n] = np.minimum(pump[i:i + n], 1 - .32 * np.exp(-np.arange(n) / SR / .07))
    m = m * pump
    # the fault: the music thins out (low-pass sweep down, back up for the question)
    g = np.ones(N); a, b = int(4.05 * SR), int(5.15 * SR); g[a:b] = .45; g[a - 2400:a] = np.linspace(1, .45, 2400); g[b:b + 9600] = np.linspace(.45, 1, 9600)
    return m * g

# ------------------------------------------------------------------ voice + mixes
VO_CHAIN = ('aresample=48000:resampler=soxr,highpass=f=80,equalizer=f=250:t=q:w=1:g=-1.5,equalizer=f=4200:t=q:w=1.2:g=1.8,'
            'acompressor=threshold=-22dB:ratio=2.4:attack=6:release=140:makeup=2,afade=t=in:d=0.02')
def vo_layer():
    import subprocess
    src = os.path.join(ROOT, 'public', 'voiceover', 'lama-take1-source.mp3')
    wav = os.path.join(ROOT, 'public', TLJ['voFile'])
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-af', VO_CHAIN, '-c:a', 'pcm_s24le', wav], check=True)
    sr, x = wavfile.read(wav); assert sr == SR
    x = x.astype(np.float64) / (np.iinfo(x.dtype).max if np.issubdtype(x.dtype, np.integer) else 1)
    if x.ndim == 2: x = x.mean(axis=1)
    v = buf(); add(v, x, TLJ['voOffset']); return v

def duck_curve(v, depth_db=-12.0):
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

music = music_layer(); sfx, keys = sfx_layer(); vo = vo_layer()
duck = duck_curve(vo); duck_s = duck_curve(vo, -6.0); duck_k = duck_curve(vo, -12.0)
hp = sos('high', 28)
write('music.wav', music * .5); write('sfx.wav', (sfx + keys) * .5); write('vo.wav', vo)
write('mix_full.wav', soft(filt(music * .42 * duck + sfx * .5 * duck_s + keys * .5 * duck_k + vo, hp)))
write('mix_no_music.wav', soft(filt(sfx * .5 * duck_s + keys * .5 * duck_k + vo, hp)))
write('mix_no_vo.wav', soft(filt(music * .5 + (sfx + keys) * .55, hp)))
json.dump(TL, open(os.path.join(OUT, 'cues.json'), 'w'))
print(f"audio → {OUT} | cues: {len(TL['sfx'])}")
