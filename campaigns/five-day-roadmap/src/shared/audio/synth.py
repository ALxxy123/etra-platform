"""
ETRA shared audio toolkit — synthesis primitives and sound-design library used by every ETRA motion campaign.
Everything is generated from code (no samples, no library music), so soundtracks built with it are original and
need no licence. Campaign scores import this module and only describe *what happens when*.
"""
import numpy as np
from scipy import signal

SR = 48000
rng = np.random.default_rng(29)

# ------------------------------------------------------------------ utils
def buf(n): return np.zeros((2, n))
def tt(d): return np.arange(int(d * SR)) / SR
def mtof(m): return 440.0 * 2 ** ((m - 69) / 12)
def noise(d): return rng.standard_normal(int(d * SR))
def sos(kind, f, order=2):
    return signal.butter(order, f, btype={'bp': 'band', 'low': 'low', 'high': 'high'}[kind], fs=SR, output='sos')
def filt(x, s): return signal.sosfilt(s, x, axis=-1)

def add(dst, x, t, gain=1.0, pan=0.0):
    i = int(round(t * SR))
    N = dst.shape[1]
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
