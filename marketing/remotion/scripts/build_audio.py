"""
ETRA — FROM QUERY TO PREDICTION · audio build (deterministic, numpy + ffmpeg only).

Reads   src/campaigns/sql-ml-practical/config/timeline.json   (single source of timing)
        public/audio/voiceover/vo0*.wav, vo_cut15.wav             (ElevenLabs VO, processed)
        public/audio/music/raw_music_v1.mp3                       (ElevenLabs Music, instrumental)
Writes  public/audio/sfx/*.wav            procedurally synthesised UI sounds + ETRA sonic signature
        public/audio/music/music_main.wav  music bed (48 kHz) trimmed to 45 s with tail fade
        public/audio/mix/main_full.wav     VO + ducked music + SFX      → -14 LUFS, ≤ -1 dBTP
        public/audio/mix/main_no_music.wav VO + SFX                      → -14 LUFS, ≤ -1 dBTP
        public/audio/mix/main_no_vo.wav    music + SFX (no ducking)      → -14 LUFS, ≤ -1 dBTP
        public/audio/mix/cut15_full.wav    15 s cutdown mix              → -14 LUFS, ≤ -1 dBTP
        public/audio/mix/vo_master.wav     VO stem on the film timeline (unprocessed levels)
Every SFX event in timeline.json is tied to a visible motion event (see its "why").
Run: python3 -I scripts/build_audio.py
"""
import json
import os
import subprocess
import sys

import numpy as np

SR = 48000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
TL = json.load(open(os.path.join(ROOT, "src/campaigns/sql-ml-practical/config/timeline.json"), encoding="utf-8"))
FPS = TL["fps"]
rng = np.random.default_rng(20261220)


def ff(*args):
    subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def read(path, start=None, dur=None):
    cmd = ["ffmpeg", "-nostdin", "-loglevel", "error"]
    if start is not None:
        cmd += ["-ss", str(start)]
    if dur is not None:
        cmd += ["-t", str(dur)]
    cmd += ["-i", path, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"]
    raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)


def write(path, x, bits=24):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    x = np.asarray(x, dtype=np.float32)
    if x.ndim == 1:
        x = np.stack([x, x], 1)
    codec = "pcm_s24le" if bits == 24 else "pcm_s16le"
    p = subprocess.run(
        ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", "-", "-c:a", codec, path],
        input=x.tobytes(),
        check=True,
    )
    return p


def db(g):
    return 10 ** (g / 20)


# ------------------------------------------------------------------ synthesis
def t_(d):
    return np.arange(int(d * SR)) / SR


def env(d, a=0.004, decay=0.2):
    t = t_(d)
    e = np.minimum(1, t / max(a, 1e-4)) * np.exp(-np.maximum(0, t - a) / decay)
    fade = np.minimum(1, (d - t) / 0.02)
    return e * np.clip(fade, 0, 1)


def onepole_lp(x, fc):
    a = np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x)
    s = 0.0
    for i, v in enumerate(x):
        s = (1 - a) * v + a * s
        y[i] = s
    return y


def hp(x, fc):
    return x - onepole_lp(x, fc)


def bell(f0, d, decay, ratio=2.0, index=1.2):
    """Soft FM bell (glass/UI tone) — no harsh highs."""
    t = t_(d)
    mod = index * np.exp(-t / (decay * 0.5)) * np.sin(2 * np.pi * f0 * ratio * t)
    return np.sin(2 * np.pi * f0 * t + mod) * env(d, 0.003, decay)


def stereo(x, width=0.0, pan=0.0):
    l = x * (1 - max(0, pan))
    r = x * (1 + min(0, pan))
    if width:
        d = int(width * SR / 1000)
        r = np.concatenate([np.zeros(d), r[:-d]]) if d else r
    return np.stack([l, r], 1)


def norm(x, peak=0.8):
    m = np.max(np.abs(x)) or 1
    return x / m * peak


SFX = {}
# soft low bloom — panels appearing / big numbers
SFX["pulse_soft"] = stereo(norm(bell(196, 0.9, 0.35, 1.0, 0.6) * 0.7 + bell(392, 0.9, 0.25, 2.0, 0.4) * 0.3), 6)
# filtered air whoosh — layout transitions
n = rng.standard_normal(int(0.6 * SR))
sweep = np.sin(np.linspace(0, np.pi, n.size)) ** 2
SFX["ui_transition"] = stereo(norm(onepole_lp(hp(n, 300), 2400) * sweep), 9)
# paper-like split: short airy noise + two soft ticks
n = rng.standard_normal(int(0.35 * SR))
sp = hp(n, 1800) * env(0.35, 0.002, 0.08)
SFX["paper_split"] = stereo(norm(onepole_lp(sp, 7000) + 0.4 * np.pad(bell(1400, 0.08, 0.02), (0, sp.size - int(0.08 * SR)))), 4)
# relationship connect: rising two-note glass
c = np.concatenate([bell(880, 0.12, 0.05), bell(1318.5, 0.35, 0.14)])
SFX["connect"] = stereo(norm(c), 5)
# keyboard: 7 soft keystrokes (filtered transients), human timing
k = np.zeros(int(0.55 * SR))
for i, off in enumerate([0, 0.07, 0.15, 0.21, 0.3, 0.38, 0.46]):
    s = int(off * SR)
    clk = hp(rng.standard_normal(int(0.03 * SR)), 2500) * env(0.03, 0.001, 0.006) * (0.7 + 0.3 * rng.random())
    k[s : s + clk.size] += clk
SFX["keys"] = stereo(norm(onepole_lp(k, 6000), 0.6), 2)
# select tick
SFX["select"] = stereo(norm(bell(1760, 0.16, 0.04, 1.5, 0.5)), 3)
# execute: confident two-note confirm
ex = np.zeros(int(0.6 * SR))
a = bell(659.3, 0.3, 0.12)
b = bell(987.8, 0.5, 0.2)
ex[: a.size] += a
ex[int(0.09 * SR) : int(0.09 * SR) + b.size] += b
SFX["execute"] = stereo(norm(ex), 6)
# row landing tick
SFX["rows"] = stereo(norm(bell(2093, 0.09, 0.025, 1.0, 0.3)), 2)
# fix: soft upward glide
t = t_(0.28)
SFX["fix"] = stereo(norm(np.sin(2 * np.pi * np.cumsum(np.linspace(740, 1110, t.size)) / SR) * env(0.28, 0.01, 0.1)), 5)
# chart: three-note ascending arpeggio
ch = np.zeros(int(0.7 * SR))
for i, f0 in enumerate([523.3, 659.3, 784.0]):
    b = bell(f0, 0.4, 0.14)
    s = int(i * 0.07 * SR)
    ch[s : s + b.size] += b * (0.8 + 0.1 * i)
SFX["chart"] = stereo(norm(ch), 6)
# feature column: short blip pair
fe = np.zeros(int(0.3 * SR))
b1, b2 = bell(1174.7, 0.12, 0.04), bell(1568, 0.18, 0.06)
fe[: b1.size] += b1
fe[int(0.05 * SR) : int(0.05 * SR) + b2.size] += b2
SFX["feature"] = stereo(norm(fe), 4)
# complete: warm major chord bell
co = sum(bell(f0, 1.2, 0.45, 2.0, 0.8) * g for f0, g in [(523.3, 1), (659.3, 0.8), (784, 0.7), (1046.5, 0.35)])
SFX["complete"] = stereo(norm(co), 8)
# ETRA sonic signature (proposed — no approved signature existed in the repo):
# rising three-note motif E5 · A5 · B5 resolving on E6 over a soft fifth pad, ~2.2 s
sig = np.zeros(int(2.4 * SR))
for f0, at, d, g in [(659.3, 0.0, 0.9, 0.8), (880.0, 0.12, 0.9, 0.8), (987.8, 0.24, 1.0, 0.75), (1318.5, 0.42, 1.9, 1.0)]:
    b = bell(f0, d, d * 0.42, 2.0, 0.9)
    s = int(at * SR)
    sig[s : s + b.size] += b * g
tp = t_(2.4)
pad = (np.sin(2 * np.pi * 164.8 * tp) + 0.6 * np.sin(2 * np.pi * 247.0 * tp)) * np.minimum(1, tp / 0.4) * np.exp(-tp / 1.1) * 0.35
SFX["signature"] = stereo(norm(sig + pad), 12)

os.makedirs(os.path.join(PUB, "audio/sfx"), exist_ok=True)
for name, x in SFX.items():
    write(os.path.join(PUB, f"audio/sfx/{name}.wav"), x)


# ------------------------------------------------------------------ helpers
def place(bus, x, frame, gain_db=0.0):
    s = int(round(frame / FPS * SR))
    e = min(bus.shape[0], s + x.shape[0])
    if e > s:
        bus[s:e] += x[: e - s] * db(gain_db)


def duck_curve(vo, depth_db=-13.0, attack=0.08, release=0.45):
    """Music gain driven by the VO envelope (smooth, no pumping)."""
    blk = int(0.01 * SR)
    m = np.abs(vo).max(1)
    nb = m.size // blk + 1
    rms = np.array([np.sqrt(np.mean(m[i * blk : (i + 1) * blk] ** 2)) if i * blk < m.size else 0 for i in range(nb)])
    active = (rms > db(-45)).astype(float)
    # hold short gaps between words
    hold = int(0.25 / 0.01)
    act = active.copy()
    last = -999
    for i, v in enumerate(active):
        if v:
            last = i
        elif i - last <= hold:
            act[i] = 1
    g = np.empty_like(act)
    cur = 0.0
    for i, v in enumerate(act):
        tc = attack if v > cur else release
        cur += (v - cur) * (1 - np.exp(-0.01 / tc))
        g[i] = cur
    gain = db(depth_db * g)
    return np.repeat(gain, blk)[: m.size]


def loudnorm(src, dst, target=-14.0, tp=-1.5):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    """Two-pass EBU R128 normalisation with ffmpeg loudnorm (linear mode)."""
    r = subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-i", src, "-af", f"loudnorm=I={target}:TP={tp}:LRA=11:print_format=json", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    js = r.stderr[r.stderr.rindex("{") : r.stderr.rindex("}") + 1]
    m = json.loads(js)
    af = (
        f"loudnorm=I={target}:TP={tp}:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
        f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true"
    )
    ff("-i", src, "-af", af + ",aresample=48000", "-ar", "48000", "-c:a", "pcm_s24le", dst)


def measure(path):
    r = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    tail = r.stderr[r.stderr.rindex("Summary:") :]
    def grab(key):
        line = [l for l in tail.splitlines() if key in l][0]
        return float(line.split(":")[1].split()[0])
    return grab("I:"), grab("Peak:")


# ------------------------------------------------------------------ main film
N = int(TL["durationInFrames"] / FPS * SR)
vo = np.zeros((N, 2))
for v in TL["voiceover"]:
    place(vo, read(os.path.join(PUB, v["file"])), v["startFrame"])

music = read(os.path.join(PUB, "audio/music/raw_music_v1.mp3"))[:N]
music = np.pad(music, ((0, N - music.shape[0]), (0, 0)))
fo = int(TL["music"]["fadeOutFromFrame"] / FPS * SR)
music[fo:] *= np.linspace(1, 0, N - fo)[:, None] ** 1.5
music[: int(0.05 * SR)] *= np.linspace(0, 1, int(0.05 * SR))[:, None]
write(os.path.join(PUB, "audio/music/music_main.wav"), music)

sfx = np.zeros((N, 2))
for e in TL["sfx"]:
    place(sfx, SFX[e["id"]], e["frame"], e["gain"])

duck = duck_curve(vo)[:, None]
MUSIC_BED = db(-7.0)  # bed level; ducked a further 13 dB while the VO speaks → VO ≈ 12 dB over music
mixes = {
    "main_full": vo + music * MUSIC_BED * duck + sfx,
    "main_no_music": vo + sfx,
    "main_no_vo": music * MUSIC_BED + sfx,
}
tmp = os.path.join(ROOT, "output", "_audio_tmp")
os.makedirs(tmp, exist_ok=True)
report = {}
for name, x in mixes.items():
    raw = os.path.join(tmp, f"{name}.wav")
    write(raw, x / max(1.0, np.max(np.abs(x)) / 0.9))
    out = os.path.join(PUB, f"audio/mix/{name}.wav")
    loudnorm(raw, out)
    report[name] = measure(out)
write(os.path.join(PUB, "audio/mix/vo_master.wav"), vo)

# ------------------------------------------------------------------ 15 s cutdown
C = TL["cutdown"]
NC = int(C["durationInFrames"] / FPS * SR)
cvo = np.zeros((NC, 2))
place(cvo, read(os.path.join(PUB, C["voFile"])), C["voStartFrame"])
cm = read(os.path.join(PUB, "audio/music/raw_music_v1.mp3"), start=C["musicFrom"])[:NC]
cm = np.pad(cm, ((0, NC - cm.shape[0]), (0, 0)))
cm[: int(0.25 * SR)] *= np.linspace(0, 1, int(0.25 * SR))[:, None]
cm[-int(0.6 * SR) :] *= np.linspace(1, 0, int(0.6 * SR))[:, None]
csfx = np.zeros((NC, 2))
for e in C["sfx"]:
    place(csfx, SFX[e["id"]], e["frame"], e["gain"])
cx = cvo + cm * MUSIC_BED * duck_curve(cvo)[:, None] + csfx
raw = os.path.join(tmp, "cut15_full.wav")
write(raw, cx / max(1.0, np.max(np.abs(cx)) / 0.9))
loudnorm(raw, os.path.join(PUB, "audio/mix/cut15_full.wav"))
report["cut15_full"] = measure(os.path.join(PUB, "audio/mix/cut15_full.wav"))

print(json.dumps({k: {"integrated_LUFS": v[0], "true_peak_dBFS": v[1]} for k, v in report.items()}, indent=1))
for k, (i, p) in report.items():
    if abs(i + 14) > 0.6 or p > -0.95:
        sys.exit(f"loudness spec failed for {k}: I={i} TP={p}")
