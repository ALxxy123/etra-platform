#!/usr/bin/env python3
"""
ETRA — The Next Experience: original score, foley/UI sound design and mix.

Everything is synthesised here (no samples, no library music), so the
soundtrack is original and needs no licence. Cue times come from
src/timeline.js via work/timeline.json. The voice-over is optional: when
assets/vo/vo-N.wav are missing, only the no-VO mix is written.

    python3 scripts/audio.py        → work/audio/{music,sfx,vo,mix_vo_raw,mix_novo_raw}.wav
"""
import json, os
import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 48000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import sys
CUT = sys.argv[1] if len(sys.argv) > 1 else '50'
TL = json.load(open(os.path.join(ROOT, 'work', 'timeline.json')))['TIMELINES'][CUT]
DUR = TL['duration']; N = int((DUR + 1) * SR); BEAT = 60 / TL['bpm']
OUT = os.path.join(ROOT, 'work', 'audio', CUT); os.makedirs(OUT, exist_ok=True)
VO_DIR = os.path.join(ROOT, 'assets', 'vo')
rng = np.random.default_rng(11)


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


# ------------------------------------------------------------------ character foley & UI
def tone_glide(f0, f1, d, decay, g, shape='exp'):
    t = tt(d); f = f0 * (f1 / f0) ** (t / d) if shape == 'exp' else f0 + (f1 - f0) * t / d
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / decay) * g

def swept(d, lo, hi, gain, seed, rise=False):
    g = np.random.default_rng(seed); n = int(d * SR); base = g.standard_normal(n); u = np.arange(n) / n
    bands = [(150, 400), (300, 800), (600, 1500), (1200, 3000), (2500, 6000), (5000, 11000)]
    pos = (lo + (hi - lo) * (u ** 1.5 if rise else np.sin(np.pi * u))) * (len(bands) - 1)
    x = sum(filt(base, sos('bp', b)) * np.clip(1 - np.abs(pos - i), 0, 1) for i, b in enumerate(bands))
    e = u ** 3 if rise else np.sin(np.pi * u) ** 2
    return x * e * gain

SFX = {
    'tick': lambda a: tone_glide(3200, 3000, 0.04, 0.008, 0.3),
    'tap': lambda a: tone_glide(1500, 1000, 0.07, 0.012, 0.4) + np.pad(filt(noise(0.01), sos('bp', (2500, 7000))) * 0.25, (0, int(0.06 * SR))),
    'ui': lambda a: np.concatenate([bell(mtof(86), 0.1, 0.5), bell(mtof(93), 0.55, 0.5)]),
    'check': lambda a: tone_glide(1800, 2400, 0.06, 0.03, 0.35),
    'success': lambda a: np.concatenate([bell(mtof(81), 0.09, 0.5), bell(mtof(86), 0.09, 0.5), bell(mtof(93), 0.9, 0.55)]),
    'notif': lambda a: np.concatenate([bell(mtof(88), 0.14, 0.6), bell(mtof(95), 0.9, 0.6)]),
    'pop': lambda a: tone_glide(900, 320, 0.09, 0.03, 0.45),
    'chip': lambda a: tone_glide(1300, 700, 0.07, 0.02, 0.32),
    'boing': lambda a: tone_glide(330, 620, 0.16, 0.08, 0.2) * (1 + 0.15 * np.sin(2 * np.pi * 28 * tt(0.16))),
    'land': lambda a: tone_glide(140, 60, 0.16, 0.05, 0.55) + np.pad(filt(noise(0.03), sos('low', 600)) * 0.22, (0, int(0.13 * SR))),
    'thud': lambda a: tone_glide(110, 55, 0.3, 0.09, 0.7) + np.pad(filt(noise(0.05), sos('low', 400)) * 0.3, (0, int(0.25 * SR))),
    'ant': lambda a: tone_glide(380, 240, 0.3, 0.2, 0.18),
    'nope': lambda a: np.concatenate([tone_glide(620, 600, 0.08, 0.06, 0.25), tone_glide(480, 420, 0.16, 0.1, 0.25)]),
    'catch': lambda a: tone_glide(700, 1100, 0.08, 0.05, 0.35),
    'icon_land': lambda a: tone_glide(220, 90, 0.18, 0.05, 0.6) + np.pad(tone_glide(2600, 2400, 0.04, 0.01, 0.25), (0, int(0.14 * SR))),
    'swish': lambda a: swept(0.35, 0.5, 0.95, 0.32, 7),
    'whoosh': lambda a: swept(0.8, 0.2, 0.85, 0.5, 5),
    'whoosh_soft': lambda a: swept(0.6, 0.4, 0.85, 0.3, 6),
    'whoosh_in': lambda a: swept(0.9, 0.1, 0.85, 0.5, 9, rise=True),
    'sheet': lambda a: swept(0.3, 0.3, 0.7, 0.28, 12),
    'shimmer': lambda a: sum(bell(mtof(m), 1.6, 0.12) for m in (93, 98, 100, 105)),
    'sparkle': lambda a: sum(bell(mtof(m), 1.0, 0.16) for m in (98, 102, 105)),
    'shine': lambda a: swept(0.9, 0.7, 1.0, 0.12, 13),
    'flash': lambda a: swept(0.5, 0.6, 1.0, 0.25, 14) + np.pad(sum(bell(mtof(m), 0.4, 0.1) for m in (93, 98)), (0, int(0.1 * SR))),
    'ticket': lambda a: sum(bell(mtof(m), 1.4, 0.2) for m in (86, 90, 93)),
}
def impact(g=1.0, deep=1.0):
    t = tt(1.6); f = (70 - 38 * (1 - np.exp(-t / .2))) * deep
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .45) + filt(noise(1.6), sos('low', 400)) * np.exp(-t / .08) * .8) * g

def sfx_layer():
    s = buf(); wet = buf()
    for cue in TL['sfx']:
        name, at = cue[0], cue[1]; a = cue[2] if len(cue) > 2 else None
        pan = float(np.sin(at * 1.7)) * 0.35
        if name in SFX:
            x = SFX[name](a); add(s, x, at, pan=pan); add(wet, x * 0.5, at)
        elif name == 'type':
            dur, n = a, cue[3]
            for k in range(int(n)):
                add(s, SFX['tick'](None) * 0.8, at + dur * k / n + rng.uniform(-.01, .01), pan=rng.uniform(-.2, .2))
        elif name == 'cards':
            for k in range(int(a)):
                add(s, swept(0.45, 0.45, 0.95, 0.26, 20 + k), at + k * 0.1, pan=-0.6 + 0.3 * k)
        elif name == 'spin':
            for k in range(int(a)):
                add(s, swept(0.4, 0.3 + 0.12 * k, 0.9, 0.3, 30 + k), at + k * 0.5, pan=np.sin(k) * .5)
        elif name in ('reveal', 'door'):
            x = swept(1.0, 0.05, 0.9, 0.35, 40, rise=True); add(s, x, at - (0.9 if name == 'door' else 0.25)); add(wet, x * .5, at - .25)
            for k, m in enumerate((81, 86, 88, 93, 98)):
                b_ = bell(mtof(m), 1.6, 0.26); add(s, b_, at + k * 0.04, pan=-0.5 + 0.25 * k); add(wet, b_, at + k * .04)
            add(s, impact(0.35, 1.2) if name == 'reveal' else impact(0.15), at)
        elif name == 'magic':
            for k, m in enumerate((79, 84, 88, 91, 96)):
                x = bell(mtof(m), 1.1, 0.28); add(s, x, at + k * 0.045, pan=-0.5 + k * 0.25); add(wet, x, at + k * 0.045)
        elif name == 'riser':
            x = swept(a, 0.05, 0.95, 0.4, 50, rise=True); add(s, x, at); add(wet, x * .5, at)
        elif name == 'impact_soft':
            add(s, impact(0.45, 0.9), at); add(wet, impact(0.2), at)
        elif name == 'drop':
            add(s, impact(0.9), at); add(wet, impact(0.3), at)
        elif name == 'impact':
            add(s, impact(0.7), at); add(wet, impact(0.25), at)
        elif name == 'sting_final':
            for k, m in enumerate((65, 72, 77, 81, 84)):
                x = bell(mtof(m), 3.2, 0.42); add(s, x, at + k * 0.012, pan=-0.4 + 0.2 * k); add(wet, x * 1.3, at + k * .012)
            add(s, impact(0.5), at)
        else:
            raise SystemExit(f'unknown sfx {name}')
    return s + 0.5 * verb(wet)


# ------------------------------------------------------------------ music
CH_GIFT = [dict(root=38, v=[50, 54, 57, 62], arp=[62, 66, 69, 74]), dict(root=33, v=[49, 52, 57, 61], arp=[61, 64, 69, 73]),
           dict(root=35, v=[50, 54, 59, 62], arp=[62, 66, 71, 74]), dict(root=31, v=[50, 55, 59, 62], arp=[62, 67, 71, 74])]
CH_TECH = [dict(root=35, v=[50, 54, 59, 61], arp=[71, 74, 78, 81]), dict(root=31, v=[50, 55, 59, 62], arp=[67, 71, 74, 79]),
           dict(root=38, v=[50, 54, 57, 61], arp=[69, 74, 78, 81]), dict(root=33, v=[49, 52, 57, 61], arp=[69, 73, 76, 81])]
LV = {  # pad marimba pluck kick clap hat shaker bass bright  (+ chord set)
    'intro': dict(pad=.35, mar=.6, plk=0, kick=0, clap=0, hat=0, shk=0, bass=0, br=.3, ch=CH_GIFT),
    'burst': dict(pad=.7, mar=.7, plk=.3, kick=0, clap=0, hat=0, shk=.4, bass=.4, br=.5, ch=CH_GIFT),
    'story': dict(pad=.45, mar=.75, plk=.35, kick=.0, clap=.0, hat=.35, shk=.55, bass=.5, br=.42, ch=CH_GIFT),
    'gift':  dict(pad=.55, mar=.7, plk=.45, kick=.75, clap=.45, hat=.5, shk=.5, bass=.7, br=.5, ch=CH_GIFT),
    'turn':  dict(pad=.7, mar=.4, plk=.5, kick=.0, clap=0, hat=.3, shk=.6, bass=.3, br=.62, ch=CH_GIFT),
    'tech':  dict(pad=.55, mar=.0, plk=.75, kick=.9, clap=.55, hat=.75, shk=.4, bass=.85, br=.72, ch=CH_TECH),
    'duo':   dict(pad=.7, mar=.6, plk=.65, kick=.85, clap=.55, hat=.6, shk=.5, bass=.8, br=.66, ch=CH_GIFT),
    'logo':  dict(pad=.8, mar=.5, plk=.3, kick=0, clap=0, hat=0, shk=.3, bass=.4, br=.6, ch=CH_GIFT),
    'end':   dict(pad=0, mar=0, plk=0, kick=0, clap=0, hat=0, shk=0, bass=0, br=.6, ch=CH_GIFT),
}
def sec_at(t):
    for a, b, n in TL['music']['sections']:
        if a <= t < b: return n
    return 'end'
MOTIF = [(0, 0), (3, 1), (6, 2), (8, 3), (10, 2), (12, 1), (14, 2)]

def music_layer():
    m = buf(); wet = buf(); pb = buf(); kicks = []
    bar = BEAT * 4; end_at = next(a for a, b, n in TL['music']['sections'] if n == 'end')
    for bi in range(int(np.ceil(DUR / bar))):
        t0 = bi * bar
        if t0 >= end_at: break
        sec = sec_at(t0 + .01); lv = LV[sec]; ch = lv['ch'][bi % 4]
        d = min(bar + 1.0, end_at - t0 + 0.5)
        for mi in ch['v']:
            x = pad(mtof(mi), d, lv['br'], lv['pad'] * 0.38) * env(int(d * SR), 0.3, 0.8)
            add(pb, x, t0); add(wet, x * .4, t0)
        for s16 in range(16):
            ts = t0 + s16 * BEAT / 4
            if ts >= end_at: break
            sc = sec_at(ts + .001); l = LV[sc]; c2 = l['ch'][bi % 4]
            for pos, deg in MOTIF:
                if pos == s16 and l['mar'] > 0:
                    x = marimba(mtof(c2['arp'][deg]), 0.6, l['mar']); add(m, x, ts, pan=0.25); add(wet, x * .35, ts)
            if l['plk'] > 0 and (s16 % 2 == 1 or sc == 'tech'):
                note = c2['arp'][(s16 // (1 if sc == 'tech' else 2)) % 4] + (0 if sc == 'tech' else 12)
                x = pluck(mtof(note), 0.35, l['plk'] * (0.45 if sc == 'tech' else 0.6), l['br'])
                add(m, x, ts, pan=-0.35 if s16 % 2 else 0.35); add(m, x * .28, ts + BEAT * .75, pan=.35)
            if s16 % 4 == 0 and l['kick'] > 0: add(m, kick(l['kick']), ts); kicks.append(ts)
            if s16 in (4, 12) and l['clap'] > 0: c = clap(l['clap']); add(m, c, ts); add(wet, c * .6, ts)
            if l['hat'] > 0 and (s16 % 4 == 2 or (sc == 'tech' and s16 % 2 == 1)): add(m, hat(l['hat'] * (1 if s16 % 4 == 2 else .55), open_=(s16 == 14)), ts, pan=.3)
            if l['shk'] > 0: add(m, shaker(l['shk'] * (1 if s16 % 2 else .55)), ts, pan=-.3)
            if l['bass'] > 0 and s16 in (0, 3, 6, 8, 11, 14):
                add(m, bass(mtof(c2['root'] + (12 if s16 in (6, 14) else 0)), BEAT / 4 * (2.6 if s16 in (0, 8) else 1.4), l['bass']), ts)
    # final chord resolves with the logo lock
    for mi in (50, 54, 57, 62, 66, 69):
        x = pad(mtof(mi), DUR - end_at + .6, .6, .5) * env(int((DUR - end_at + .6) * SR), .02, DUR - end_at, 3.2)
        add(pb, x, end_at); add(wet, x * .5, end_at)
    add(m, bass(mtof(38), 2.2, .6), end_at)
    m = m + filt(pb, sos('high', 190)) + 0.24 * filt(verb(wet), sos('high', 150))
    m = filt(m, sos('high', 32))
    pump = np.ones(N)
    for k in kicks:
        i = int(k * SR); n = min(int(.22 * SR), N - i)
        if n > 0: pump[i:i + n] = np.minimum(pump[i:i + n], 1 - .3 * np.exp(-np.arange(n) / SR / .06))
    return m * pump


# ------------------------------------------------------------------ voice + mix
def vo_layer():
    v = buf(); found = 0
    for cue in TL['vo']:
        p = os.path.join(VO_DIR, f"{TL.get('voPrefix', 'vo')}-{cue['line']}.wav")
        if not os.path.exists(p): continue
        sr, x = wavfile.read(p); assert sr == SR, p
        x = x.astype(np.float64) / (np.iinfo(x.dtype).max if np.issubdtype(x.dtype, np.integer) else 1)
        if x.ndim == 2: x = x.mean(axis=1)
        add(v, x, cue['at']); found += 1
    return v, found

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

music = music_layer(); sfx = sfx_layer(); vo, nvo = vo_layer()
write('music.wav', music * .5); write('sfx.wav', sfx * .5)
write('mix_novo_raw.wav', soft(filt(music * .5 + sfx * .55, sos('high', 28))))
if nvo:
    duck = duck_curve(vo)
    write('vo.wav', vo)
    write('mix_vo_raw.wav', soft(filt(music * .42 * duck + sfx * .5 * duck ** .75 + vo, sos('high', 28))))
print(f'audio → {OUT} | VO lines found: {nvo}/{len(TL["vo"])}')
