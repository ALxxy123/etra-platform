#!/usr/bin/env python3
"""
ETRA — THE FIVE-DAY ROADMAP: original score, sound design and mixes (generated from code: no samples, no library
music, so nothing to license). Every cue is read from config/timeline.json — the same clock the picture uses.

Music: premium minimal electronic, 112 BPM, F (Fm9 → Db → Ab → Eb loop; a different tempo, key, harmony and
instrumentation from the previous two ETRA ads). It is progressive: ONE new layer joins at every station.
  hook      0 → 4.5   sub pulse, a held Fm(add9) haze, a clock-like 8th tick; five rising mallet notes on «خمسة»
  day 01    +kick on 1 & 3, 8th-note sub bass
  day 02    +16th mallet arpeggio
  day 03    +off-beat hats, rim on 2 & 4
  day 04    +a high counter-line (bells)
  day 05    a one-bar breakdown on «وفي اليوم الخامس», the full groove drops on «تجمع», and on «متكاملة» the
            harmony lifts to F MAJOR (the success moment) with a swell into the pull-back
  end card  open F(6) groove, light; the ETRA five-bell sonic signature on «إترا», then a clean tail
SFX: node activation (pitch rises station by station), node completion, camera air moves, the real typing in the lab,
subnet split ticks, trunk/OSPF/STP/BPDU cues, tier drops, packets, CTA tap. Ducking: music −10 dB, SFX −5 dB under
the voice.
    python3 src/campaigns/five-day-roadmap/audio/score.py
      → output/five-day-roadmap/audio/{music,sfx,vo,mix_full,mix_no_music,mix_no_vo}.wav (pre-master) + cues.json
"""
import json, os, subprocess, sys
import numpy as np
from scipy.io import wavfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'src', 'shared', 'audio'))
from synth import *  # noqa: E402,F401,F403  (SR, add, buf, instruments, SFX, verb, filt, sos …)

CFG = os.path.join(ROOT, 'src', 'campaigns', 'five-day-roadmap', 'config')
TL = json.load(open(os.path.join(CFG, 'timeline.json')))
STATES = json.load(open(os.path.join(ROOT, 'public', 'assets', 'etra', 'ui', 'h', 'states.json')))
DUR = TL['duration']; N = int((DUR + 1) * SR); BEAT = 60 / TL['music']['bpm']; BAR = BEAT * 4
OUT = os.path.join(ROOT, 'output', 'five-day-roadmap', 'audio'); os.makedirs(OUT, exist_ok=True)
H, NODES, D1, D2, D3, D4, D5, E = TL['hook'], TL['nodes'], TL['day1'], TL['day2'], TL['day3'], TL['day4'], TL['day5'], TL['end']
CAM = TL['cam']

# ------------------------------------------------------------------ sound design for this campaign
NODE_NOTES = [77, 79, 80, 82, 84]       # F5 G5 Ab5 Bb5 C6 — each station a step higher
SFX.update({
    'node': lambda c: M(tone_glide(2400, 1800, .03, .01, .16), bell(mtof(c[2]), 1.1, .2), bell(mtof(c[2] + 12), .5, .05)),
    'done': lambda c: M(bell(mtof(c[2] + 7), .7, .12), tone_glide(1800, 2600, .05, .02, .05)),
    'air': lambda c: swept(c[2], .2, .75, .2, int(c[1] * 13) % 89),
    'tick8': lambda c: tone_glide(5200, 5000, .02, .005, .045),
    'mallet5': lambda c: marimba(mtof(c[2]), .9, .55),
    'split': lambda c: M(*[np.pad(tone_glide(2600 - 300 * k, 2300 - 300 * k, .04, .01, .14), (int(k * .07 * SR), 0)) for k in range(4)]),
    'digits': lambda c: swept(.35, .5, .95, .1, 41),
    'trunk': lambda c: M(swept(.4, .3, .8, .14, 43), tone_glide(600, 1200, .3, .2, .05)),
    'tag': lambda c: M(tone_glide(1500, 1500, .05, .02, .12), bell(mtof(93), .3, .06)),
    'arrive': lambda c: M(bell(mtof(89), .5, .1), tone_glide(1200, 900, .05, .02, .06)),
    'route3': lambda c: M(swept(.5, .2, .7, .12, 47), bell(mtof(84), .5, .07)),
    'block': lambda c: M(tone_glide(260, 130, .18, .06, .3), filt(noise(.06), sos('bp', (300, 1500))) * np.exp(-tt(.06) / .02) * .1),
    'guard': lambda c: M(tone_glide(420, 160, .3, .12, .22), filt(noise(.12), sos('bp', (600, 3000))) * np.exp(-tt(.12) / .03) * .12),
    'tier': lambda c: M(tone_glide(140, 55, .4, .14, .55), filt(noise(.08), sos('low', 500)) * np.exp(-tt(.08) / .03) * .3, bell(mtof(c[2]), 1.2, .09)),
    'pcs': lambda c: M(*[np.pad(tone_glide(3000 + 90 * k, 2700, .025, .006, .05), (int(k * .025 * SR), 0)) for k in range(12)]),
    'success': lambda c: M(*[np.pad(bell(mtof(m), 1.6, .2), (int(k * .07 * SR), 0)) for k, m in enumerate((77, 81, 84, 89))]),
    'strike': lambda c: filt(noise(.12), sos('bp', (2500, 7000))) * np.exp(-tt(.12) / .05) * .12,
})
KEYS = ('key', 'enter', 'data', 'resp')

def build_cues():
    C = []
    # hook: the line reveal, the 5, the five-stop preview
    C += [['air', 0.0, .9], ['impact_soft', H['five'] + .05], ['txt', H['sub']]]
    for i in range(5): C.append(['mallet5', H['days'][0] + i * .085, [65, 68, 72, 75, 77][i]])
    # every camera move between stations: a quiet air move
    for (a, ka), (b, kb) in zip(CAM, CAM[1:]):
        if ka != kb and kb != 'map': C.append(['air', a, max(.4, b - a + .15)])
    C.append(['whoosh_in', CAM[-2][0] - .2])
    # nodes: activation and completion
    for i, n in enumerate(NODES):
        C.append(['node', n['active'], NODE_NOTES[i]])
        if i < 4: C.append(['done', n['done'], NODE_NOTES[i]])
    # day 01: real typing of the real command, enter, output, then IP / subnet split
    cmd = next(s for s in STATES['states'] if s['name'] == 'type0')['inputText']['value']; te = D1['type'] + len(cmd) / D1['cps']
    for i in range(len(cmd)): C.append(['key', D1['type'] + (i + .5) * (te - D1['type']) / len(cmd), (i * .618) % 1])
    C += [['enter', te + .1], ['data', te + .12], ['resp', te + .26], ['hl', D1['rings']], ['digits', D1['ip']], ['split', D1['split']], ['pop', D1['ranges']]]
    # day 02: switches, VLAN colours, trunk, the tagged frame and its arrival
    C += [['pop3d', D2['switches']], ['paint', D2['vlans']], ['trunk', D2['trunk']], ['tag', D2['packet'] + .35], ['arrive', D2['packet'] + .9]]
    # day 03: SVI routing, OSPF hellos, FULL
    C += [['pop3d', D3['svi']], ['route3', D3['route']], ['hello', D3['ospf'] + .3], ['full', D3['full']]]
    # day 04: STP root, blocking, BPDU guard
    C += [['pop3d', D4['tri']], ['chip', D4['root']], ['block', D4['block']], ['guard', D4['guard'] + .42]]
    # day 05: tiers drop in, hosts, packets, the completion
    C += [['tier', D5['core'], 65], ['tier', D5['dist'], 60], ['tier', D5['access'], 53], ['pcs', D5['pcs']], ['data', D5['packets']], ['success', D5['complete']]]
    # end card
    C += [['reveal', E['logo']], ['txt', E['name']], ['pop', E['date']], ['pop', E['price']], ['strike', E['price'] + .45],
          ['chip', E['offers']], ['chip', E['offers'] + .14], ['pop', E['cta']], ['tap', E['press']], ['url', E['url']], ['sting_final', E['sign']]]
    return sorted(C, key=lambda c: c[1])

CUES = build_cues()

def sfx_layer():
    s = buf(N); wet = buf(N); kb = buf(N)
    for cue in CUES:
        name, at = cue[0], cue[1]
        pan = float(np.sin(at * 1.7)) * 0.3
        if name == 'sting_final':   # the ETRA sonic signature (the same five bells as every ETRA ad)
            for k, m in enumerate((62, 69, 74, 77, 81)):
                x = bell(mtof(m), 3.2, .4); add(s, x, at + k * .012, pan=-.4 + .2 * k); add(wet, x * 1.3, at + k * .012)
            add(s, impact(.5), at)
        elif name in SFX:
            x = SFX[name](cue); x = stereo(x) if name == 'air' else x
            add(kb if name in KEYS else s, x, at, pan=0 if name == 'air' else pan * (.3 if name == 'key' else 1)); add(wet, x * (.15 if name in KEYS else .5), at)
        else:
            raise SystemExit(f'unknown sfx {name}')
    return s + 0.45 * verb(wet), kb

# ------------------------------------------------------------------ music
# Fm9 → Db(maj7) → Ab(add9) → Eb(sus); the success chord is F major
LOOP = [dict(root=41, v=[53, 56, 60, 67], arp=[65, 68, 72, 79]), dict(root=37, v=[53, 56, 60, 65], arp=[65, 68, 72, 77]),
        dict(root=44, v=[51, 56, 60, 63], arp=[63, 68, 70, 75]), dict(root=39, v=[51, 55, 58, 65], arp=[63, 67, 70, 75])]
LIFT = dict(root=41, v=[53, 57, 60, 65, 69], arp=[65, 69, 72, 77])
ENDC = dict(root=41, v=[53, 57, 60, 62], arp=[65, 69, 72, 74])       # F6 — sits under the D–A–D–F–A signature bells
G0 = D5['core'] - 6 * BAR            # beat grid: the day-5 drop («تجمع») lands on a downbeat
BREAK = (D5['core'] - BAR * 0.75, D5['core'])

def layers(t):
    """which layers are on at time t (one more per station)"""
    on = {'pad': 1, 'kick': 0, 'bass': 0, 'arp': 0, 'hat': 0, 'rim': 0, 'bell': 0, 'tick': 0}
    if t < NODES[0]['active']: on['tick'] = 1; on['pad'] = .7; return on
    on['kick'] = on['bass'] = 1
    if t >= NODES[1]['active'] - .05: on['arp'] = 1
    if t >= NODES[2]['active'] - .05: on['hat'] = on['rim'] = 1
    if t >= NODES[3]['active'] - .05: on['bell'] = 1
    if BREAK[0] <= t < BREAK[1]: on.update(kick=0, bass=0, hat=0, rim=0, bell=0, arp=.5)
    if t >= E['fade']: on.update(arp=.55, hat=.5, rim=0, bell=0)
    return on

def music_layer():
    m = buf(N); wet = buf(N); pb = buf(N); kicks = []
    end_at = E['sign'] + .05
    # hook: sub pulse + haze + clock tick
    d = NODES[0]['active'] + 1.0
    for mi in (29, 41, 53, 56, 60, 67):
        x = pad(mtof(mi), d, .2, .28 if mi < 45 else .16) * env(int(d * SR), 1.0, 1.0); add(pb, x, 0); add(wet, x * .5, 0)
    for k in range(int(NODES[0]['active'] / (BEAT / 2))):
        at = .35 + k * BEAT / 2
        if at < NODES[0]['active'] - .1: add(m, SFX['tick8'](['', at]) * (.6 if k % 2 else 1), at, pan=.25 if k % 2 else -.25)
    for k in range(3):
        at = .9 + k * BAR * .9
        add(m, tone_glide(62, 41, .5, .18, .2), at)
    # the groove, bar by bar from the grid origin
    nb = int(np.ceil((end_at - G0) / BAR)); ci = 0
    for bi in range(-1, nb):
        t0 = G0 + bi * BAR
        if t0 + BAR < NODES[0]['active'] - .05: continue
        lifted = t0 >= D5['complete'] - BAR * .5 and t0 < E['fade']
        ch = ENDC if t0 >= E['fade'] - .2 else (LIFT if lifted else LOOP[ci % 4]); ci += 1
        for s16 in range(16):
            ts = t0 + s16 * BEAT / 4
            if ts >= end_at or ts < NODES[0]['active'] - .02: continue
            L = layers(ts)
            if s16 % 8 == 0:
                dd = min(BAR / 2 + .8, end_at - ts + .5)
                for mi in ch['v']:
                    x = pad(mtof(mi), dd, .35 + .35 * (ts > D5['core']), .3 * L['pad']) * env(int(dd * SR), .2, .7); add(pb, x, ts); add(wet, x * .4, ts)
            if L['kick'] and s16 in (0, 8) or (L['kick'] and ts >= D5['core'] and s16 in (4, 12) and ts < E['fade']):
                add(m, kick(.8 if ts < D5['core'] else .9), ts); kicks.append(ts)
            if L['kick'] == 0 and ts >= E['fade'] and s16 == 0: add(m, kick(.45), ts); kicks.append(ts)
            if L['bass'] and s16 % 2 == 0:
                add(m, bass(mtof(ch['root']), BEAT / 2 * .85, .55 * (1 if s16 % 4 == 0 else .72)), ts)
            if L['arp'] and (s16 % 2 == 0 or ts >= NODES[2]['active']):
                note = ch['arp'][s16 % 4] + (12 if (s16 // 4) % 2 else 0)
                x = marimba(mtof(note), .4, .32 * L['arp']); add(m, x, ts, pan=-.4 if s16 % 2 else .4); add(wet, x * .35, ts)
            if L['hat'] and s16 % 4 == 2: add(m, hat(.42 * L['hat']), ts, pan=.3)
            if L['hat'] and ts >= D5['core'] and s16 % 2 == 1 and ts < E['fade']: add(m, hat(.18), ts, pan=-.25)
            if L['rim'] and s16 in (4, 12): x = snap_perc(.35); add(m, x, ts, pan=-.2); add(wet, x * .4, ts)
            if L['bell'] and s16 in (0, 6, 10) and ts < E['fade']:
                x = bell(mtof(ch['arp'][(s16 // 4 + bi) % 4] + 12), .9, .085); add(m, x, ts, pan=.45); add(wet, x * .8, ts)
    # risers: into day 01, into the day-5 drop, into the pull-back / end card
    for at, d2 in ((NODES[0]['active'] - .85, .9), (BREAK[0] - .1, BREAK[1] - BREAK[0] + .15), (D5['complete'] + .1, 1.0)):
        x = swept(d2, .05, .95, .26, int(at * 10), rise=True); add(m, stereo(x), at); add(wet, stereo(x) * .5, at)
    # success: F major bloom on «متكاملة»
    c0 = D5['complete']; dd = 2.6
    for mi in (29, 41, 53, 57, 60, 65, 69, 72):
        x = pad(mtof(mi), dd, .8, .38) * env(int(dd * SR), .06, 1.4, 3.0); add(pb, x, c0); add(wet, x * .6, c0)
    add(m, bass(mtof(41), 1.2, .7), c0); add(m, impact(.4, .9), c0)
    # tail: an open F6 under the signature
    dd = DUR - end_at + .5
    for mi in (29, 41, 53, 57, 62, 69):
        x = pad(mtof(mi), dd, .5, .36) * env(int(dd * SR), .05, dd - .3, 3.0); add(pb, x, end_at); add(wet, x * .5, end_at)
    m = m + filt(pb, sos('high', 110)) + .28 * filt(verb(wet), sos('high', 150)); m = filt(m, sos('high', 28))
    pump = np.ones(N)
    for k in kicks:
        i = int(k * SR); n = min(int(.22 * SR), N - i)
        if n > 0: pump[i:i + n] = np.minimum(pump[i:i + n], 1 - .28 * np.exp(-np.arange(n) / SR / .07))
    return m * pump

# ------------------------------------------------------------------ voice + mixes
VO_CHAIN = ('aresample=48000:resampler=soxr,highpass=f=80,equalizer=f=250:t=q:w=1:g=-1.5,equalizer=f=4200:t=q:w=1.2:g=1.8,'
            'acompressor=threshold=-22dB:ratio=2.4:attack=6:release=140:makeup=2,afade=t=in:d=0.02')
def vo_layer():
    src = os.path.join(ROOT, 'public', TL['voFile'])
    wav = os.path.join(OUT, 'vo_processed.wav')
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
    duck = duck_curve(vo, -10.0); duck_s = duck_curve(vo, -5.0); duck_k = duck_curve(vo, -10.0)
    hp = sos('high', 28)
    write('music.wav', music * .5); write('sfx.wav', (sfx + keys) * .5); write('vo.wav', vo)
    write('mix_full.wav', soft(filt(music * .44 * duck + sfx * .5 * duck_s + keys * .5 * duck_k + vo, hp)))
    write('mix_no_music.wav', soft(filt(sfx * .5 * duck_s + keys * .5 * duck_k + vo, hp)))
    write('mix_no_vo.wav', soft(filt(music * .5 + (sfx + keys) * .55, hp)))
    json.dump({'sfx': CUES}, open(os.path.join(OUT, 'cues.json'), 'w'))
    print(f"audio → {OUT} | cues: {len(CUES)} | grid origin {G0:.3f}s, bar {BAR:.3f}s")
