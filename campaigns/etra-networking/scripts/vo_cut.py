#!/usr/bin/env python3
"""
Cut the approved ElevenLabs take into the 8 VO lines and apply the same voice
chain as the ETRA Ambassadors ad (HPF 75, −1.5 dB @220, +2 dB @3.6k, 2.5:1
comp, short fades). Lines are split on natural pauses only — nothing inside a
sentence is edited.

    python3 scripts/vo_cut.py assets/vo/elevenlabs-take-source.mp3 [a-b,a-b,…]
"""
import os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = sys.argv[1]
EXPECT = int(os.environ.get('VO_LINES', 8))
PREFIX = os.environ.get('VO_PREFIX', 'vo')
# optional explicit line bounds "a-b,a-b,..." (seconds) when pauses are too short to split on alone
BOUNDS = [tuple(map(float, x.split('-'))) for x in sys.argv[2].split(',')] if len(sys.argv) > 2 else None
chain = ('aresample=48000:resampler=soxr,highpass=f=75,equalizer=f=220:t=q:w=1:g=-1.5,equalizer=f=3600:t=q:w=1.2:g=2,'
         'acompressor=threshold=-22dB:ratio=2.5:attack=6:release=140:makeup=2,afade=t=in:d=0.02,areverse,afade=t=in:d=0.08,areverse')

dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout)
log = subprocess.run(['ffmpeg', '-hide_banner', '-i', src, '-af', 'silencedetect=n=-40dB:d=0.35', '-f', 'null', '-'], capture_output=True, text=True).stderr
starts = [float(x) for x in re.findall(r'silence_start: ([\d.]+)', log)]
ends = [float(x) for x in re.findall(r'silence_end: ([\d.]+)', log)]
# speech segments = gaps between silences
segs, cur = [], 0.0
for s, e in zip(starts, ends):
    if s - cur > 0.25: segs.append((max(0, cur - 0.06), s + 0.1))
    cur = e
if dur - cur > 0.25: segs.append((max(0, cur - 0.06), dur))
# the longest pauses are the line breaks: merge the shortest gaps until EXPECT lines remain
while len(segs) > EXPECT:
    gaps = [segs[i + 1][0] - segs[i][1] for i in range(len(segs) - 1)]
    i = gaps.index(min(gaps)); segs[i:i + 2] = [(segs[i][0], segs[i + 1][1])]
if BOUNDS: segs = BOUNDS
if len(segs) != EXPECT:
    sys.exit(f'found {len(segs)} lines, expected {EXPECT} — check the take')
os.makedirs(os.path.join(ROOT, 'assets', 'vo'), exist_ok=True)
for n, (a, b) in enumerate(segs, 1):
    out = os.path.join(ROOT, 'assets', 'vo', f'{PREFIX}-{n}.wav')
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-af', f'atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS,{chain}', '-c:a', 'pcm_s24le', out], check=True)
    print(f'vo-{n}: {a:6.2f} → {b:6.2f}  ({b - a:4.2f}s)')
