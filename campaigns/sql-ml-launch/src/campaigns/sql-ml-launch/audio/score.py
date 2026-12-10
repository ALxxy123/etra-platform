#!/usr/bin/env python3
"""
ETRA — FROM DATA TO INTELLIGENCE: original score, sound design and mixes, generated from code (no samples, no library
music — nothing to license). Every cue is read from config/timeline.json, the clock the picture uses.

Music: premium minimal cinematic electronic, 96 BPM, D (Dm9 → Bbmaj9 → Fmaj7 → Csus; resolves to D MAJOR at the
moment the journey is complete). New tempo, key, harmony and instrument set — glass FM plucks, a filtered organic pad,
granular data textures — not the marimba/bell palette of the networking ads.
  S1 «البداية من البيانات»   one digital pulse on the first cell; a micro-tick for every cell as the table grows
  S2 «SQL»                   a quiet pluck layer and sub; soft keys as the query is written; on RUN the organised digital
                             rhythm starts (kick, clicks) — the grid's downbeat is the moment the query executes
  S3 «تجهيز البيانات»         the build: 16th hats, moving bass, brighter pad
  S4 «تعلّم الآلة»            full groove; the model mesh brings a glass swell; the D-major completion on the pull-back
  S5 «الكشف»                 the music drops out (the inserted VO silence); a cut of air for the 115° wipe; the title lands
                             on a low bloom
  S6 «سجّل الآن»             a light, open groove; the ETRA sonic signature (the five bells of every ETRA ad); clean tail
Ducking: music −10 dB, SFX −5 dB under the voice.
    python3 src/campaigns/sql-ml-launch/audio/score.py → output/sql-ml-launch/audio/*.wav (pre-master) + cues.json
"""
import json, os, subprocess, sys
import numpy as np
from scipy.io import wavfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'src', 'shared', 'audio'))
from synth import *  # noqa: E402,F401,F403

CFG = os.path.join(ROOT, 'src', 'campaigns', 'sql-ml-launch', 'config')
TL = json.load(open(os.path.join(CFG, 'timeline.json')))
DUR = TL['duration']; N = int((DUR + 1) * SR); BEAT = 60 / TL['music']['bpm']; BAR = BEAT * 4
OUT = os.path.join(ROOT, 'output', 'sql-ml-launch', 'audio'); os.makedirs(OUT, exist_ok=True)
S1, S2, S3, S4, S5, S6 = (TL[k] for k in ('s1', 's2', 's3', 's4', 's5', 's6'))

def glass_pluck(f, d=0.7, g=1.0, bright=1.0):
    """FM glass pluck — the lead colour of this campaign"""
    t = tt(d); mod = (2.2 * bright) * np.exp(-t / .09) * np.sin(2 * np.pi * f * 2.0 * t)
    return (np.sin(2 * np.pi * f * t + mod) * np.exp(-t / (d * .32)) + .25 * np.sin(2 * np.pi * f * 3 * t) * np.exp(-t / .05)) * .3 * g
def organ_pad(f, d, bright=.4, g=1.0):
    """filtered, slowly breathing pad (organic synth texture)"""
    x = pad(f, d, bright, g); n = x.shape[1]; lfo = .78 + .22 * np.sin(2 * np.pi * .23 * np.arange(n) / SR)
    return x * lfo
def micro(f, g=.1): return tone_glide(f, f * .92, .03, .008, g)
def click(g=.3): return M(filt(noise(.012), sos('bp', (3000, 9000))) * np.exp(-tt(.012) / .002) * g, tone_glide(4200, 3600, .012, .003, g * .4))
def sub_pulse(g=1.0):
    t = tt(1.4); f = 38 + 30 * np.exp(-t / .06)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .5) * g

# cell times of scene 01 (must match ProceduralDataGrid: start = split + d*0.105 + hash*0.05)
def hsh(n): s = np.sin(n * 127.1 + 311.7) * 43758.5453; return s - np.floor(s)
HERO = (4, 1); CELL_T = sorted((S1['split'] + (abs(r - HERO[0]) + abs(c - HERO[1])) * .105 + hsh(r * 7 + c) * .05, abs(r - HERO[0]) + abs(c - HERO[1]))
                               for r in range(9) for c in range(4) if (r, c) != HERO)
LINE_T = [S2['editor'] + .18 + i * .22 for i in range(7)]
QLEN = [29, 34, 31, 16, 13, 33, 31]

SFX.update({
    'cellpulse': lambda c: M(np.sin(2 * np.pi * 880 * tt(1.2)) * np.exp(-tt(1.2) / .35) * .18, sub_pulse(.6), np.sin(2 * np.pi * 1760 * tt(.4)) * np.exp(-tt(.4) / .08) * .05),
    'cell': lambda c: micro(1400 + 260 * c[2], .07),
    'grid': lambda c: swept(.9, .3, .9, .12, 17),
    'connect': lambda c: M(tone_glide(900, 1800, .22, .1, .1), glass_pluck(mtof(86), .5, .5)),
    'qkey': lambda c: key(c[2]) * .55,
    'run': lambda c: M(tone_glide(400, 2400, .32, .2, .12), glass_pluck(mtof(81), .6, .6), click(.4)),
    'scan': lambda c: swept(.6, .5, 1.0, .12, 23),
    'rowlit': lambda c: micro(2100 + 120 * c[2], .09),
    'fly': lambda c: stereo(swept(1.1, .2, .85, .26, 31)),
    'land': lambda c: M(click(.22), glass_pluck(mtof(74 + c[2] * 2), .3, .25)),
    'nullflag': lambda c: M(tone_glide(700, 520, .2, .08, .12), tone_glide(700, 520, .2, .08, .1)[::-1] * .0),
    'cleanfix': lambda c: M(glass_pluck(mtof(81), .5, .5), glass_pluck(mtof(88), .7, .4)),
    'feature': lambda c: M(*[np.pad(glass_pluck(mtof(m), .5, .35), (int(k * .06 * SR), 0)) for k, m in enumerate((74, 78, 81, 86))]),
    'scatter': lambda c: M(chatter(1.2, 5, 60, .35, 2500, 7000), swept(1.0, .3, .9, .14, 37)),
    'split': lambda c: M(click(.3), glass_pluck(mtof(83), .4, .35)),
    'mesh': lambda c: M(swept(1.4, .1, .7, .16, 41, rise=True), *[np.pad(glass_pluck(mtof(m), 1.2, .25, .6), (int(k * .09 * SR), 0)) for k, m in enumerate((62, 69, 74, 78, 81))]),
    'evalt': lambda c: M(*[np.pad(micro(2600 + 90 * k, .06), (int(k * .03 * SR), 0)) for k in range(10)]),
    'air': lambda c: stereo(swept(c[2], .15, .7, .2, int(c[1] * 13) % 89)),
    'wipe': lambda c: M(swept(1.1, .4, 1.0, .32, 53), tone_glide(1600, 3200, .5, .3, .04)),
    'presents': lambda c: M(sub_pulse(.45), glass_pluck(mtof(62), 1.6, .35, .5)),
    'titlehit': lambda c: M(impact(.55, .8), *[glass_pluck(mtof(m), 2.2, .22, .5) for m in (50, 57, 62, 66, 69)]),
    'logo': lambda c: sum(glass_pluck(mtof(m), 1.4, .18) for m in (86, 90, 93)),
    'row': lambda c: M(click(.18), micro(1900 + 200 * c[2], .06)),
    'strike': lambda c: filt(noise(.12), sos('bp', (2500, 7000))) * np.exp(-tt(.12) / .05) * .1,
})
KEYS = ('qkey',)

def build_cues():
    C = [['cellpulse', S1['cell']], ['grid', S1['split'] + .1]]
    C += [['cell', t, d / 6] for t, d in CELL_T]
    C += [['air', S2['pull'] - .1, 1.6], ['connect', S2['rel'] + .3], ['connect', S2['rel'] + .55], ['air', S2['editor'] - .4, .9]]
    for i, t0 in enumerate(LINE_T):        # soft keys while each query line is written
        n = max(3, QLEN[i] // 6)
        for k in range(n): C.append(['qkey', t0 + k * .3 / n, ((i * 7 + k) * .618) % 1])
    C += [['run', S2['run']], ['scan', S2['run'] + .05]]
    C += [['rowlit', S2['run'] + .12 + r * .05, r / 9] for r in range(9)]
    C += [['fly', S2['rows'] - .05]] + [['land', S2['rows'] + r * .08 + 1.05, r] for r in range(5)]
    C += [['nullflag', S3['null']], ['cleanfix', S3['clean']], ['feature', S3['feature']], ['scatter', S3['points'] + .1], ['air', S3['points'], 1.4]]
    C += [['split', S4['split']], ['mesh', S4['fit'] - .1], ['evalt', S4['eval']], ['air', S4['pull'], 1.8]]
    C += [['wipe', S5['collapse'] - .05], ['presents', S5['presents']], ['titlehit', S5['title']], ['logo', S5['logo']]]
    C += [['row', S6['rows'] + k * .18, k] for k in range(3)] + [['row', S6['price'], 3], ['strike', S6['price'] + .35],
          ['row', S6['offers'], 4], ['row', S6['offers'] + .15, 5], ['pop', S6['cta']], ['tap', S6['press']], ['url', S6['url']], ['sting_final', S6['sign']]]
    return sorted(C, key=lambda c: c[1])
CUES = build_cues()

def sfx_layer():
    s = buf(N); wet = buf(N); kb = buf(N)
    for cue in CUES:
        name, at = cue[0], cue[1]; pan = float(np.sin(at * 1.7)) * .3
        if name == 'sting_final':   # the ETRA sonic signature: the same five bells as every ETRA ad
            for k, m in enumerate((62, 69, 74, 77, 81)):
                x = bell(mtof(m), 3.2, .4); add(s, x, at + k * .012, pan=-.4 + .2 * k); add(wet, x * 1.3, at + k * .012)
            add(s, impact(.45), at)
        elif name in SFX:
            x = SFX[name](cue)
            add(kb if name in KEYS else s, x, at, pan=pan * (.4 if name in KEYS else 1)); add(wet, x * (.12 if name in KEYS else .5), at)
        else: raise SystemExit(f'unknown sfx {name}')
    return s + .45 * verb(wet), kb

# ------------------------------------------------------------------ music
LOOP = [dict(root=38, v=[50, 53, 57, 64], arp=[62, 65, 69, 76]), dict(root=34, v=[50, 53, 57, 62], arp=[62, 65, 69, 74]),
        dict(root=41, v=[52, 55, 57, 64], arp=[60, 64, 69, 72]), dict(root=36, v=[50, 55, 60, 62], arp=[60, 62, 67, 74])]
LIFT = dict(root=38, v=[50, 54, 57, 62, 66], arp=[62, 66, 69, 74])        # D major — the journey complete
ENDC = dict(root=38, v=[50, 54, 57, 64], arp=[62, 66, 69, 76])            # D(add9) under the signature
G0 = S2['run']                                                          # downbeat = the query executes
LIFT_AT, DROP_AT = S4['pull'], S4['drop']
END_GROOVE = S6['card'] + .3

def music_layer():
    m = buf(N); pb = buf(N); wet = buf(N); kicks = []
    # S1–S2 intro: Dm9 haze, slowly opening; sub pulse every bar
    d = G0 + .5
    for mi in (38, 50, 53, 57, 64):
        x = organ_pad(mtof(mi), d, .15 + .1 * (mi > 50), .26 if mi < 45 else .15) * env(int(d * SR), 2.5, .6); add(pb, x, 0); add(wet, x * .5, 0)
    # quiet pluck layer from the tables (S2): 8ths, sparse
    for k in range(int((G0 - S2['pull']) / (BEAT / 2))):
        ts = S2['pull'] + .3 + k * BEAT / 2
        if ts >= G0 - .05: break
        if k % 3 == 2: continue
        x = glass_pluck(mtof([62, 69, 65, 72][k % 4]), .6, .3, .5); add(m, x, ts, pan=-.35 if k % 2 else .35); add(wet, x * .5, ts)
    for k in range(int((G0 - S2['pull']) / BAR) + 1):
        at = S2['pull'] + k * BAR
        if at < G0: add(m, bass(mtof(38), BAR * .6, .35), at)
    # the grid
    nb = int(np.ceil((DUR - G0) / BAR)); ci = 0
    for bi in range(nb):
        t0 = G0 + bi * BAR
        lifted = LIFT_AT - BAR * .5 <= t0 < DROP_AT
        endg = t0 >= END_GROOVE - .1
        if DROP_AT <= t0 < S5['title'] - .05: ci += 1; continue          # the drop: music out under the reveal
        ch = ENDC if endg or t0 >= S5['title'] - .05 else (LIFT if lifted else LOOP[ci % 4]); ci += 1
        for s16 in range(16):
            ts = t0 + s16 * BEAT / 4
            if ts >= S6['sign'] + .05 or (DROP_AT <= ts < S5['title'] - .05): continue
            reveal = S5['title'] - .05 <= ts < END_GROOVE        # after the title: pad only, then the light groove
            build = ts >= S3['result']; full = ts >= S4['move']
            if s16 % 8 == 0:
                dd = min(BAR / 2 + 1.0, S6['sign'] + 1.2 - ts)
                br = .25 + .2 * build + .2 * full
                for mi in ch['v']:
                    x = organ_pad(mtof(mi), dd, br, .27) * env(int(dd * SR), .25, .8); add(pb, x, ts); add(wet, x * .45, ts)
            if reveal: continue
            if s16 in (0, 8) or (full and not endg and s16 in (4, 12) and lifted):
                add(m, kick(.72 if not full else .82), ts); kicks.append(ts)
            if s16 % 2 == 1 and not endg: add(m, click(.16 if not build else .22), ts, pan=.3 if s16 % 4 == 1 else -.3)
            if build and s16 % 2 == 0 and not endg: add(m, hat(.28 if s16 % 4 else .16), ts, pan=.25)
            if endg and s16 % 4 == 2: add(m, shaker(.5), ts, pan=.2)
            if s16 % 4 == 0 or (build and s16 % 2 == 0):
                note = ch['root'] + (12 if (full and s16 % 8 == 6) else 0)
                add(m, bass(mtof(note), BEAT / 2 * .8, .5 * (1 if s16 % 4 == 0 else .7)), ts)
            if (s16 % 2 == 0) or (full and not endg):
                note = ch['arp'][(s16 // 2) % 4] + (12 if (s16 // 8) % 2 and full else 0)
                x = glass_pluck(mtof(note), .45, (.22 if not full else .28) * (.7 if endg else 1), .6 + .4 * full); add(m, x, ts, pan=-.45 if s16 % 4 == 0 else .45); add(wet, x * .45, ts)
    # risers: into the build, into the completion
    for at, d2 in ((S3['result'] - .9, 1.0), (LIFT_AT - 1.2, 1.25)):
        x = stereo(swept(d2, .05, .95, .24, int(at * 10), rise=True)); add(m, x, at); add(wet, x * .5, at)
    # completion: D major bloom on the pull-back
    dd = 2.4
    for mi in (26, 38, 50, 54, 57, 62, 66, 69):
        x = organ_pad(mtof(mi), dd, .75, .36) * env(int(dd * SR), .08, 1.3, 3.0); add(pb, x, LIFT_AT); add(wet, x * .6, LIFT_AT)
    add(m, bass(mtof(38), 1.2, .65), LIFT_AT); add(m, impact(.35, .9), LIFT_AT)
    # the title bloom and the tail under the signature
    for at, dd, vs in ((S5['title'], S6['card'] - S5['title'] + .8, (26, 38, 50, 54, 57, 64)), (S6['sign'], DUR - S6['sign'] + .4, (26, 38, 50, 54, 57, 64, 69))):
        for mi in vs:
            x = organ_pad(mtof(mi), dd, .45, .3) * env(int(dd * SR), .4, min(1.6, dd - .5), 3.0); add(pb, x, at); add(wet, x * .5, at)
    m = m + filt(pb, sos('high', 90)) + .3 * filt(verb(wet), sos('high', 140)); m = filt(m, sos('high', 28))
    pump = np.ones(N)
    for k in kicks:
        i = int(k * SR); n = min(int(.24 * SR), N - i)
        if n > 0: pump[i:i + n] = np.minimum(pump[i:i + n], 1 - .3 * np.exp(-np.arange(n) / SR / .08))
    return m * pump

# ------------------------------------------------------------------ voice + mixes
VO_CHAIN = ('aresample=48000:resampler=soxr,highpass=f=80,equalizer=f=250:t=q:w=1:g=-1.5,equalizer=f=4200:t=q:w=1.2:g=1.8,'
            'acompressor=threshold=-22dB:ratio=2.4:attack=6:release=140:makeup=2,afade=t=in:d=0.02')
def vo_layer():
    src = os.path.join(ROOT, 'public', 'audio', 'voiceover', 'vo-lama-final.wav'); wav = os.path.join(OUT, 'vo_processed.wav')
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
    duck = duck_curve(vo, -10.0); duck_s = duck_curve(vo, -5.0)
    hp = sos('high', 28)
    write('music.wav', music * .5); write('sfx.wav', (sfx + keys) * .5); write('vo.wav', vo)
    write('mix_full.wav', soft(filt(music * .44 * duck + sfx * .5 * duck_s + keys * .45 * duck_s + vo, hp)))
    write('mix_no_music.wav', soft(filt(sfx * .5 * duck_s + keys * .45 * duck_s + vo, hp)))
    write('mix_no_vo.wav', soft(filt(music * .5 + (sfx + keys) * .55, hp)))
    json.dump({'sfx': CUES}, open(os.path.join(OUT, 'cues.json'), 'w'))
    print(f'audio → {OUT} | cues: {len(CUES)} | grid origin {G0:.3f}s, bar {BAR:.3f}s')
