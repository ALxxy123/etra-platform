#!/usr/bin/env python3
"""
ETRA Graphic Design Bootcamp — original score, character foley and mix.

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
TL = json.load(open(os.path.join(ROOT, 'work', 'timeline.json')))['TIMELINES']['45']
DUR = TL['duration']; N = int((DUR + 1) * SR); BEAT = 60 / TL['bpm']
OUT = os.path.join(ROOT, 'work', 'audio'); os.makedirs(OUT, exist_ok=True)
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
    'click': lambda a: tone_glide(1400, 900, 0.08, 0.012, 0.45) + np.pad(filt(noise(0.01), sos('bp', (2000, 7000))) * 0.3, (0, int(0.07 * SR))),
    'bloop': lambda a: tone_glide(260, 720, 0.18, 0.09, 0.5),
    'pop': lambda a: tone_glide(900 * (a or 1), 300 * (a or 1), 0.09, 0.03, 0.5),
    'chip': lambda a: tone_glide(1300, 700, 0.07, 0.02, 0.35),
    'boing': lambda a: tone_glide(330, 620, 0.16, 0.08, 0.22) * (1 + 0.15 * np.sin(2 * np.pi * 28 * tt(0.16))),
    'land': lambda a: tone_glide(140, 60, 0.16, 0.05, 0.6) + np.pad(filt(noise(0.03), sos('low', 600)) * 0.25, (0, int(0.13 * SR))),
    'ant': lambda a: tone_glide(520, 300, 0.22, 0.12, 0.18),
    'stretch': lambda a: tone_glide(180, 900, 0.38, 0.4, 0.28) * (1 + 0.3 * np.sin(2 * np.pi * 34 * tt(0.38))),
    'snap': lambda a: snap_perc(1.0),
    'zip': lambda a: tone_glide(400, 1600, 0.25, 0.2, 0.16),
    'ui': lambda a: np.concatenate([bell(mtof(84), 0.12, 0.6), bell(mtof(91), 0.5, 0.6)]),
    'ding': lambda a: bell(mtof(96), 1.2, 0.6),
    'check': lambda a: np.concatenate([bell(mtof(88), 0.07, 0.55), bell(mtof(93), 0.7, 0.55)]),
    'sad': lambda a: np.concatenate([tone_glide(520, 500, 0.18, 0.15, 0.3), tone_glide(400, 330, 0.35, 0.2, 0.3)]),
    'scribble': lambda a: filt(noise(a), sos('bp', (1500, 5000))) * (0.4 + 0.6 * np.abs(np.sin(2 * np.pi * 7.3 * tt(a)))) * 0.16,
    'shimmer': lambda a: sum(bell(mtof(m), 1.2, 0.18) for m in (91, 96, 100)),
    'whoosh': lambda a: swept(0.7, 0.2, 0.8, 0.5, 5),
    'whoosh_soft': lambda a: swept(0.6, 0.4, 0.85, 0.3, 6),
    'swish': lambda a: swept(0.35, 0.5, 0.95, 0.35, 7),
    'whip': lambda a: swept(0.45, 0.15, 0.95, 0.6, 8),
    'whoosh_in': lambda a: swept(0.9, 0.1, 0.85, 0.55, 9, rise=True),
    'cert': lambda a: np.concatenate([swept(0.3, 0.6, 0.9, 0.3, 10), bell(mtof(96), 1.0, 0.5)]),
}
def impact(g=1.0):
    t = tt(1.6); f = 70 - 38 * (1 - np.exp(-t / .2))
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .45) + filt(noise(1.6), sos('low', 400)) * np.exp(-t / .08) * .8) * g

def sfx_layer():
    s = buf(); wet = buf()
    for cue in TL['sfx']:
        name, at = cue[0], cue[1]; a = cue[2] if len(cue) > 2 else None
        pan = float(np.sin(at * 1.7)) * 0.35
        if name in SFX:
            x = SFX[name](a); add(s, x, at, pan=pan); add(wet, x * 0.5, at)
        elif name == 'pops':
            for k in range(int(a)):
                x = SFX['pop'](1 + 0.14 * k); add(s, x, at + k * 0.125, pan=-0.4 + 0.25 * k); add(wet, x * .4, at + k * .125)
        elif name == 'magic':
            for k, m in enumerate((79, 84, 88, 91, 96)):
                x = bell(mtof(m), 1.1, 0.3); add(s, x, at + k * 0.045, pan=-0.5 + k * 0.25); add(wet, x, at + k * 0.045)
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


# ------------------------------------------------------------------ music: F major, I–V–vi–IV
CH = [dict(root=41, v=[53, 57, 60, 64], arp=[65, 69, 72, 77]), dict(root=36, v=[52, 55, 60, 62], arp=[64, 67, 72, 74]),
      dict(root=38, v=[50, 57, 60, 65], arp=[62, 65, 69, 74]), dict(root=34, v=[50, 53, 58, 62], arp=[62, 65, 70, 74])]
LV = {  # pad marimba pluck kick clap hat shaker bass bright
    'hook':    dict(pad=.45, mar=.7, plk=0, kick=0, clap=0, hat=0, shk=0, bass=0, br=.3),
    'build':   dict(pad=.55, mar=.75, plk=.35, kick=0, clap=0, hat=.45, shk=.6, bass=.55, br=.4),
    'drop':    dict(pad=.7, mar=.8, plk=.5, kick=.9, clap=.6, hat=.6, shk=.6, bass=.8, br=.55),
    'groove':  dict(pad=.6, mar=.7, plk=.5, kick=.85, clap=.55, hat=.55, shk=.5, bass=.75, br=.5),
    'groove2': dict(pad=.62, mar=.75, plk=.6, kick=.85, clap=.6, hat=.65, shk=.6, bass=.8, br=.6),
    'lift':    dict(pad=.75, mar=.6, plk=.65, kick=.5, clap=.0, hat=.5, shk=.7, bass=.5, br=.68),
    'outro':   dict(pad=.65, mar=.75, plk=.5, kick=.85, clap=.55, hat=.55, shk=.5, bass=.75, br=.6),
    'end':     dict(pad=0, mar=0, plk=0, kick=0, clap=0, hat=0, shk=0, bass=0, br=.6),
}
def sec_at(t):
    for a, b, n in TL['music']['sections']:
        if a <= t < b: return n
    return 'end'
# marimba hook motif (16ths positions in a bar, scale degrees into the chord arp)
MOTIF = [(0, 0), (3, 1), (6, 2), (8, 3), (10, 2), (12, 1), (14, 2)]

def music_layer():
    m = buf(); wet = buf(); pb = buf(); kicks = []
    bar = BEAT * 4; end_at = next(a for a, b, n in TL['music']['sections'] if n == 'end')
    for bi in range(int(np.ceil(DUR / bar))):
        t0 = bi * bar
        if t0 >= end_at: break
        ch = CH[bi % 4]; sec = sec_at(t0 + .01); lv = LV[sec]
        d = min(bar + 1.0, end_at - t0 + 0.5)
        for mi in ch['v']:
            x = pad(mtof(mi), d, lv['br'], lv['pad'] * 0.38) * env(int(d * SR), 0.3, 0.8)
            add(pb, x, t0); add(wet, x * .4, t0)
        for s16 in range(16):
            ts = t0 + s16 * BEAT / 4
            if ts >= end_at: break
            sc = sec_at(ts + .001); l = LV[sc]
            for pos, deg in MOTIF:
                if pos == s16 and l['mar'] > 0:
                    note = ch['arp'][deg] + (12 if sc in ('groove2', 'lift') and pos >= 8 else 0)
                    x = marimba(mtof(note), 0.6, l['mar']); add(m, x, ts, pan=0.25); add(wet, x * .35, ts)
            if s16 % 2 == 1 and l['plk'] > 0:
                x = pluck(mtof(ch['arp'][(s16 // 2) % 4] + 12), 0.4, l['plk'] * 0.6, l['br'])
                add(m, x, ts, pan=-0.35); add(m, x * .3, ts + BEAT * .75, pan=.35)
            if s16 % 4 == 0 and l['kick'] > 0:
                if not (sc == 'lift' and s16 % 8 == 4):
                    add(m, kick(l['kick']), ts); kicks.append(ts)
            if s16 in (4, 12) and l['clap'] > 0: c = clap(l['clap']); add(m, c, ts); add(wet, c * .6, ts)
            if s16 % 4 == 2 and l['hat'] > 0: add(m, hat(l['hat'], open_=(s16 == 14)), ts, pan=.3)
            if l['shk'] > 0: add(m, shaker(l['shk'] * (1 if s16 % 2 else .55)), ts, pan=-.3)
            if l['bass'] > 0 and s16 in (0, 3, 6, 8, 11, 14):
                add(m, bass(mtof(ch['root'] + (12 if s16 in (6, 14) else 0)), BEAT / 4 * (2.6 if s16 in (0, 8) else 1.4), l['bass']), ts)
        # build riser into the drop, and into the lift→outro
    for (a, b) in ((9.0, 11.0), (36.0, 38.0)):
        x = swept(b - a, 0.05, 0.95, 0.35, int(a), rise=True); add(m, x, a); add(wet, x * .6, a)
    # final chord: resolves with the logo lock
    for mi in (53, 57, 60, 64, 65, 72):
        x = pad(mtof(mi), DUR - end_at + .6, .6, .5) * env(int((DUR - end_at + .6) * SR), .02, DUR - end_at, 3.5)
        add(pb, x, end_at); add(wet, x * .4, end_at)
    add(m, bass(mtof(41), 2.0, .55), end_at)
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
        p = os.path.join(VO_DIR, f"vo-{cue['line']}.wav")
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
