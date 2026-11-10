#!/usr/bin/env python3
"""
ETRA Ambassadors — original score, sound design and mix.

Everything here is synthesised from scratch (no samples, no third-party
music), so the soundtrack is wholly original and cleared for commercial use.
Cue times come from src/timeline.js via work/timeline.json.

    python3 scripts/audio.py --cut 45      # → work/audio/45/{music,sfx,vo,mix_vo,mix_novo}.wav
"""
import argparse, json, os
import numpy as np
from scipy import signal

SR = 48000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rng = np.random.default_rng(7)

ap = argparse.ArgumentParser()
ap.add_argument('--cut', default='45')
ap.add_argument('--vo-dir', default=os.path.join(ROOT, 'assets', 'vo'))
args = ap.parse_args()

TL = json.load(open(os.path.join(ROOT, 'work', 'timeline.json')))['TIMELINES'][args.cut]
DUR = TL['duration']
N = int(DUR * SR) + SR  # one second of tail room, trimmed at the end
BEAT = 60 / TL['bpm']
OUT = os.path.join(ROOT, 'work', 'audio', args.cut)
os.makedirs(OUT, exist_ok=True)


# ---------------------------------------------------------------- utilities
def buf():
    return np.zeros((2, N), dtype=np.float64)

def add(dst, x, t, gain=1.0, pan=0.0):
    """mix mono or stereo x into dst at time t (s), equal-power pan."""
    i = int(round(t * SR))
    if i >= N:
        return
    if x.ndim == 1:
        l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
        x = np.vstack([x * l * 1.4142, x * r * 1.4142])
    # de-click: every clip gets a 1 ms fade-in and a 6 ms fade-out
    x = x.copy(); fi, fo = min(48, x.shape[1]), min(288, x.shape[1])
    x[:, :fi] *= np.linspace(0, 1, fi); x[:, -fo:] *= np.linspace(1, 0, fo)
    j = min(N, i + x.shape[1])
    if i < 0:
        x = x[:, -i:]; i = 0; j = min(N, x.shape[1])
    dst[:, i:j] += gain * x[:, : j - i]

def tt(d):
    return np.arange(int(d * SR)) / SR

def mtof(m):
    return 440.0 * 2 ** ((m - 69) / 12)

def sos(kind, f, order=2, q=None):
    if kind == 'bp':
        return signal.butter(order, [f[0], f[1]], btype='band', fs=SR, output='sos')
    return signal.butter(order, f, btype=kind, fs=SR, output='sos')

def filt(x, s):
    return signal.sosfilt(s, x, axis=-1)

def noise(d):
    return rng.standard_normal(int(d * SR))

def env_ar(n, a, r, curve=3.0):
    """attack/release envelope over n samples, a & r in seconds."""
    t = np.arange(n) / SR
    e = np.ones(n)
    if a > 0:
        e *= np.clip(t / a, 0, 1) ** 1.5
    rel_start = n / SR - r
    e *= np.where(t > rel_start, np.exp(-curve * (t - rel_start) / max(r, 1e-3)), 1)
    return e

def reverb_ir(seconds=2.6, bright=0.5, seed=3):
    g = np.random.default_rng(seed)
    n = int(seconds * SR)
    t = np.arange(n) / SR
    decay = np.exp(-6.9 * t / seconds)
    ir = g.standard_normal((2, n)) * decay
    ir = filt(ir, sos('low', 2500 + 6000 * bright, 1))
    ir[:, : int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR))  # pre-delay softening
    return ir / np.sqrt((ir ** 2).sum(axis=1, keepdims=True))

def convolve(x, ir):
    return np.vstack([signal.fftconvolve(x[c], ir[c])[: x.shape[1]] for c in range(2)])

IR_HALL = reverb_ir(2.8, 0.45)
IR_ROOM = reverb_ir(1.2, 0.6, 5)


# ---------------------------------------------------------------- instruments
def pad_note(f, d, bright=0.5, detune=(-7, 0, 7)):
    t = tt(d)
    out = np.zeros((2, len(t)))
    for k, cents in enumerate(detune):
        ff = f * 2 ** (cents / 1200)
        ph = rng.uniform(0, 2 * np.pi, 16)
        x = np.zeros(len(t))
        for h in range(1, 14):
            amp = (1 / h) * np.exp(-(h - 1) * (1.15 - bright))
            if ff * h > 9000:
                break
            x += amp * np.sin(2 * np.pi * ff * h * t + ph[h])
        # slow breathing on the brightness
        x *= 1 + 0.08 * np.sin(2 * np.pi * 0.23 * t + k)
        pan = (k - 1) * 0.7
        out[0] += x * np.cos((pan + 1) * np.pi / 4)
        out[1] += x * np.sin((pan + 1) * np.pi / 4)
    return out / 6

def pluck(f, d=0.9, bright=1.0):
    t = tt(d)
    x = (np.sin(2 * np.pi * f * t) * np.exp(-t / 0.42)
         + 0.35 * bright * np.sin(4 * np.pi * f * t) * np.exp(-t / 0.13)
         + 0.12 * bright * np.sin(6 * np.pi * f * t) * np.exp(-t / 0.06))
    x[: int(0.003 * SR)] *= np.linspace(0, 1, int(0.003 * SR))
    return x * 0.5

def kick(d=0.5, gain=1.0):
    t = tt(d)
    f = 46 + 95 * np.exp(-t / 0.035)
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) * np.exp(-t / 0.28)
    click = filt(noise(0.008), sos('high', 2500)) * np.linspace(1, 0, int(0.008 * SR)) * 0.25
    x[: len(click)] += click
    return x * gain

def hat(d=0.09, gain=1.0):
    x = filt(noise(d), sos('high', 7500, 2)) * np.exp(-tt(d) / 0.022)
    return x * 0.22 * gain

def clap(gain=1.0):
    d = 0.35
    x = filt(noise(d), sos('bp', (900, 2600), 2))
    e = np.zeros(len(x))
    t = tt(d)
    for off in (0, 0.011, 0.022):
        e += np.where(t >= off, np.exp(-(t - off) / (0.012 if off < 0.02 else 0.12)), 0)
    return x * e * 0.32 * gain

def sub(f, d, gain=1.0):
    t = tt(d)
    x = np.sin(2 * np.pi * f * t) + 0.18 * np.sin(4 * np.pi * f * t)
    return x * env_ar(len(t), 0.01, min(0.25, d * 0.6)) * 0.55 * gain

def bell(f, d=2.5, gain=1.0):
    t = tt(d)
    mod = 2.0 * np.exp(-t / 0.6) * np.sin(2 * np.pi * f * 3.5 * t)
    x = np.sin(2 * np.pi * f * t + mod) * np.exp(-t / (d * 0.32))
    x[: int(0.002 * SR)] *= np.linspace(0, 1, int(0.002 * SR))
    return x * gain * 0.4


# ---------------------------------------------------------------- sound design
BANDS = [(80, 200), (150, 400), (300, 800), (600, 1500), (1200, 3000), (2500, 6000), (5000, 11000)]

def swept_noise(d, path, env, seed=0):
    """noise whose spectral centre follows `path` (0..1 over BANDS) in time."""
    g = np.random.default_rng(seed)
    n = int(d * SR)
    base = g.standard_normal(n)
    pos = np.clip(path(np.arange(n) / n), 0, 1) * (len(BANDS) - 1)
    x = np.zeros(n)
    for b, (lo, hi) in enumerate(BANDS):
        w = np.clip(1 - np.abs(pos - b), 0, 1)
        if w.max() <= 0:
            continue
        x += filt(base, sos('bp', (lo, hi), 2)) * w
    return x * env(np.arange(n) / n)

def whoosh(d=0.7, lo=0.25, hi=0.75, gain=1.0, seed=1, pan_sweep=0.8):
    x = swept_noise(d, lambda u: lo + (hi - lo) * np.sin(np.pi * u), lambda u: np.sin(np.pi * u) ** 2.2, seed)
    t = np.arange(len(x)) / len(x)
    pan = -pan_sweep + 2 * pan_sweep * t
    st = np.vstack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)])
    return st * gain * 0.55

def whoosh_in(d=0.6, gain=1.0, seed=4):
    x = swept_noise(d, lambda u: 0.15 + 0.7 * u ** 1.5, lambda u: u ** 3.2, seed)
    return x * gain * 0.6

def riser(d, gain=1.0, seed=9):
    x = swept_noise(d, lambda u: 0.05 + 0.9 * u ** 1.6, lambda u: (u ** 2.4) * (1 - np.clip((u - 0.985) / 0.015, 0, 1)), seed)
    t = tt(d)
    f = 180 * (8 ** (t / d))
    tone = np.sin(2 * np.pi * np.cumsum(f) / SR) * (t / d) ** 3 * 0.18
    return (x * 0.5 + tone[: len(x)]) * gain

def impact(gain=1.0, deep=1.0):
    d = 2.0
    t = tt(d)
    f = 62 * deep - 26 * deep * (1 - np.exp(-t / 0.25))
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.55)
    thud = filt(noise(d), sos('low', 380, 2)) * np.exp(-t / 0.09) * 0.9
    air = filt(noise(d), sos('high', 3000, 2)) * np.exp(-t / 0.05) * 0.12
    return (boom * 0.9 + thud + air) * gain

def tick(f=3200, gain=1.0):
    d = 0.05
    t = tt(d)
    return np.sin(2 * np.pi * f * t) * np.exp(-t / 0.008) * 0.35 * gain

def blip(f1=880, f2=1320, gain=1.0):
    d = 0.22
    t = tt(d)
    f = np.where(t < 0.05, f1, f2)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.07) * 0.28 * gain

def flare(gain=1.0):
    d = 1.4
    t = tt(d)
    x = sum(np.sin(2 * np.pi * f * t + i) for i, f in enumerate([2349, 2793, 3520, 4699])) * np.exp(-t / 0.35) * 0.08
    x += filt(noise(d), sos('high', 5000, 2)) * np.exp(-t / 0.18) * 0.12
    return x * gain


# D-minor pentatonic for glimmers (D F G A C)
PENTA = [74, 77, 79, 81, 84, 86, 89, 91, 93]

def sfx_layer():
    s = buf(); wet = buf()
    for cue in TL['sfx']:
        name, at = cue[0], cue[1]
        arg = cue[2] if len(cue) > 2 else None
        if name == 'ping':
            add(s, bell(mtof(86), 1.6, 0.45), at); add(wet, bell(mtof(86), 1.6, 0.45), at)
        elif name == 'whoosh_soft':
            add(s, whoosh(0.9, 0.45, 0.8, 0.45, seed=int(at * 10)), at)
        elif name == 'whoosh':
            add(s, whoosh(0.75, 0.3, 0.8, 0.8, seed=int(at * 10)), at)
        elif name == 'deep_whoosh':
            add(s, whoosh(0.85, 0.05, 0.45, 1.0, seed=11, pan_sweep=0.3), at)
        elif name in ('whoosh_in', 'whoosh_rev'):
            x = whoosh_in(0.62, 0.8, seed=int(at * 10)); add(s, x, at - 0.02)
        elif name == 'pulse':
            d = 0.6; t = tt(d)
            x = np.sin(2 * np.pi * 110 * t) * np.exp(-t / 0.16) * 0.5 + np.sin(2 * np.pi * 1760 * t) * np.exp(-t / 0.08) * 0.05
            add(s, x, at); add(wet, x * 0.4, at)
        elif name == 'glimmer':
            for i, m in enumerate([74, 77, 81, 84, 86, 89]):
                b = bell(mtof(m), 1.2, 0.18); add(s, b, at + i * 0.07, pan=-0.6 + i * 0.24); add(wet, b, at + i * 0.07)
        elif name == 'impact':
            add(s, impact(0.95), at); add(wet, impact(0.35), at)
        elif name == 'ticks':
            for i in range(6):
                add(s, tick(2600 + i * 180, 0.7), at + i * 0.05, pan=-0.5 + i * 0.2)
        elif name == 'tick':
            add(s, tick(3000, 0.8), at)
        elif name == 'riser':
            x = riser(arg, 0.55, seed=int(at)); add(s, x, at); add(wet, x * 0.5, at)
        elif name == 'flare':
            x = flare(0.9); add(s, x, at); add(wet, x, at)
        elif name in ('sting', 'sting_final'):
            big = name == 'sting_final'
            notes = [62, 69, 74, 76, 81] if big else [69, 74, 76, 81]
            for i, m in enumerate(notes):
                b = bell(mtof(m), 3.5 if big else 2.4, 0.42 if big else 0.34)
                add(s, b, at + i * 0.012, pan=-0.4 + 0.2 * i); add(wet, b * 1.3, at + i * 0.012)
            add(s, impact(0.7 if big else 0.45, 0.9), at)
            add(wet, flare(0.5), at)
        elif name == 'card':
            add(s, blip(880, 1320, 0.8), at); add(s, whoosh(0.4, 0.5, 0.85, 0.35, seed=int(at * 10)), at - 0.05)
            add(wet, blip(880, 1320, 0.4), at)
        elif name == 'net':
            # one glimmer per ring of the network, climbing
            for k in range(9):
                b = bell(mtof(PENTA[k % len(PENTA)]), 1.3, 0.14)
                tk = at + 0.25 + k * 0.55
                add(s, b, tk, pan=0.6 * np.sin(k)); add(wet, b * 1.4, tk)
        elif name == 'click':
            d = 0.12; t = tt(d)
            x = np.sin(2 * np.pi * 1200 * t) * np.exp(-t / 0.012) * 0.4 + filt(noise(d), sos('bp', (2000, 6000))) * np.exp(-t / 0.006) * 0.3
            x += np.sin(2 * np.pi * 140 * t) * np.exp(-t / 0.04) * 0.4
            add(s, x, at)
        elif name == 'type':
            n = 23
            for i in range(n):
                add(s, tick(2200 + rng.uniform(-300, 600), 0.35), at + arg * i / n + rng.uniform(-0.008, 0.008), pan=rng.uniform(-0.3, 0.3))
        elif name == 'ui':
            add(s, bell(mtof(81), 0.8, 0.22), at); add(s, bell(mtof(86), 0.8, 0.2), at + 0.09)
            add(wet, bell(mtof(86), 0.8, 0.2), at + 0.09)
    return s + 0.55 * convolve(wet, IR_HALL)


# ---------------------------------------------------------------- music
CHORDS = [  # Dm9, Bbmaj7, Fadd9, Csus2 — i VI III VII
    dict(root=38, voicing=[50, 57, 64, 65], arp=[62, 65, 69, 72, 76, 72, 69, 65]),
    dict(root=34, voicing=[46, 53, 62, 69], arp=[58, 62, 65, 69, 74, 69, 65, 62]),
    dict(root=41, voicing=[53, 60, 67, 69], arp=[60, 65, 67, 69, 72, 69, 67, 65]),
    dict(root=36, voicing=[48, 55, 62, 67], arp=[60, 62, 67, 72, 74, 72, 67, 62]),
]
LEVEL = {  # pad, arp, kick, hat, bass, clap, pad brightness
    'intro':  dict(pad=.55, arp=0, kick=0, hat=0, bass=0, clap=0, bright=.25),
    'build':  dict(pad=.65, arp=.42, kick=0, hat=.35, bass=0, clap=0, bright=.38),
    'lift':   dict(pad=.8, arp=.5, kick=0, hat=0, bass=.0, clap=0, bright=.5),
    'groove': dict(pad=.7, arp=.55, kick=.85, hat=.6, bass=.75, clap=0, bright=.5),
    'peak':   dict(pad=.9, arp=.65, kick=.95, hat=.75, bass=.85, clap=.6, bright=.68),
    'outro':  dict(pad=.75, arp=.5, kick=.7, hat=.45, bass=.7, clap=0, bright=.55),
    'end':    dict(pad=0, arp=0, kick=0, hat=0, bass=0, clap=0, bright=.5),
}

def section_at(t):
    for a, b, name in TL['music']['sections']:
        if a <= t < b:
            return name
    return 'end'

def music_layer():
    m = buf(); wet = buf(); kicks = []
    bar = BEAT * 4
    nbars = int(np.ceil(DUR / bar))
    end_at = next(a for a, b, n in TL['music']['sections'] if n == 'end')
    for bi in range(nbars):
        t0 = bi * bar
        if t0 >= end_at:
            break
        ch = CHORDS[bi % 4]
        sec = section_at(t0 + 0.01)
        lv = LEVEL[sec]
        # pad — overlapping bars so chords breathe into each other
        d = min(bar + 1.4, end_at - t0 + 0.6)
        for mi in ch['voicing']:
            x = pad_note(mtof(mi), d, lv['bright'])
            x *= env_ar(x.shape[1], 0.6 if sec != 'intro' else 1.2, 1.2)
            lowg = 0.6 if mi < 55 else 1.0
            add(m, x * lv['pad'] * 0.55 * lowg, t0); add(wet, x * lv['pad'] * 0.35 * lowg, t0)
        # sub drone in the intro for weight
        if sec in ('intro', 'lift'):
            add(m, sub(mtof(ch['root']), bar + 0.4, 0.28), t0)
        for s in range(8):  # 8th notes
            ts = t0 + s * BEAT / 2
            if ts >= end_at:
                break
            sec_s = section_at(ts + 0.001); l2 = LEVEL[sec_s]
            if l2['arp'] > 0:
                note = ch['arp'][s] + (12 if sec_s == 'peak' and s % 2 else 0)
                p = pluck(mtof(note), 0.9, 0.8 + 0.4 * l2['bright'])
                pan = 0.35 if s % 2 else -0.35
                add(m, p * l2['arp'] * 0.42, ts, pan=pan)
                add(wet, p * l2['arp'] * 0.3, ts)
                # dotted-eighth echo, opposite side
                add(m, p * l2['arp'] * 0.16, ts + BEAT * 0.75, pan=-pan)
            if s % 2 == 0 and l2['kick'] > 0:
                add(m, kick(gain=l2['kick'] * 0.95), ts); kicks.append(ts)
            if s % 2 == 1 and l2['hat'] > 0:
                add(m, hat(gain=l2['hat']), ts, pan=0.25)
            if s in (2, 6) and l2['clap'] > 0:
                c = clap(l2['clap']); add(m, c, ts); add(wet, c * 0.8, ts)
            if l2['bass'] > 0 and s in (0, 3, 4, 6):
                dd = BEAT / 2 * (1.6 if s in (0, 4) else 0.9)
                add(m, sub(mtof(ch['root'] + 12 if s == 6 else ch['root']), dd, l2['bass']), ts)
    # final chord — the music resolves exactly as the logo locks
    for mi in [50, 57, 62, 64, 65, 69]:
        x = pad_note(mtof(mi), DUR - end_at + 0.8, 0.55)
        x *= env_ar(x.shape[1], 0.02, DUR - end_at, curve=3.6)
        add(m, x * 0.3, end_at); add(wet, x * 0.32, end_at)
    add(m, sub(mtof(38), 2.4, 0.45), end_at)
    m = m + 0.32 * convolve(wet, IR_HALL)
    # sidechain pump from the kick
    pump = np.ones(N)
    for k in kicks:
        i = int(k * SR); n = int(0.26 * SR)
        if i < N:
            seg = 1 - 0.32 * np.exp(-np.arange(min(n, N - i)) / SR / 0.07)
            pump[i:i + len(seg)] = np.minimum(pump[i:i + len(seg)], seg)
    m = filt(m, sos('high', 32, 2))
    return m * pump, end_at


# ---------------------------------------------------------------- voice
def read_wav(p):
    from scipy.io import wavfile
    sr, x = wavfile.read(p)
    if np.issubdtype(x.dtype, np.integer):
        x = x.astype(np.float64) / np.iinfo(x.dtype).max
    x = x.astype(np.float64)
    if x.ndim == 2:
        x = x.mean(axis=1)
    assert sr == SR, f'{p}: {sr} Hz'
    return x

def vo_layer():
    v = buf()
    for cue in TL['vo']:
        x = read_wav(os.path.join(args.vo_dir, f"vo-{cue['line']}.wav"))
        add(v, x, cue['at'])
    return v

def duck_curve(v, depth_db=-12.0):
    e = np.abs(v).mean(axis=0)
    win = int(0.05 * SR)
    e = np.convolve(e, np.ones(win) / win, mode='same')
    target = np.where(e > 0.01, 10 ** (depth_db / 20), 1.0)
    # attack 80 ms, release 450 ms (one-pole, run on a decimated grid for speed)
    hop = 48
    tg = target[::hop]
    out = np.empty_like(tg); g = 1.0
    a, r = np.exp(-hop / (0.08 * SR)), np.exp(-hop / (0.45 * SR))
    for i, x in enumerate(tg):
        c = a if x < g else r
        g = c * g + (1 - c) * x; out[i] = g
    return np.repeat(out, hop)[:N]


def write(name, x):
    from scipy.io import wavfile
    x = x[:, : int(DUR * SR)]
    # 10 ms fade-out guard at the very end
    f = int(0.01 * SR); x[:, -f:] *= np.linspace(1, 0, f)
    wavfile.write(os.path.join(OUT, name), SR, (np.clip(x, -1, 1).T).astype(np.float32))

def soft_clip(x, ceiling=0.94):
    return ceiling * np.tanh(x / ceiling)


music, end_at = music_layer()
sfx = sfx_layer()
vo = vo_layer()
duck = duck_curve(vo)

# stems at unity relative balance
write('music.wav', music * 0.5)
write('sfx.wav', sfx * 0.5)
write('vo.wav', vo)

mix_vo = soft_clip(filt(music * 0.42 * duck + sfx * 0.5 * duck ** 0.75 + vo * 1.0, sos('high', 28, 2)))
mix_novo = soft_clip(filt(music * 0.5 + sfx * 0.55, sos('high', 28, 2)))
write('mix_vo_raw.wav', mix_vo)
write('mix_novo_raw.wav', mix_novo)
print('audio →', OUT, '| music resolves at', end_at, 's')
