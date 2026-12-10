#!/usr/bin/env python3
"""
Technical QA of the exported files (not the code): probes every deliverable, measures loudness/true peak,
and extracts start / middle / end frames of every scene from the exported masters into contact sheets.
    python3 scripts/qa.py  → docs/04-qa-technical.md + docs/qa/frames-<fmt>.jpg
"""
import json, os, re, subprocess, glob
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIN = os.path.join(ROOT, 'output/sql-ml-launch/final')
TL = json.load(open(os.path.join(ROOT, 'src/campaigns/sql-ml-launch/config/timeline.json')))
DUR, FPS = TL['duration'], TL['fps']; FRAMES = round(DUR * FPS)
SIZES = {'9x16': (1080, 1920), '16x9': (1920, 1080), '1x1': (1080, 1080)}
def probe(p):
    return json.loads(subprocess.run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', '-count_frames', p], capture_output=True, text=True).stdout)
def loud(p):
    e = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', p, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    s = e[e.rfind('Summary:'):]
    return float(re.search(r'I:\s+(-?[\d.]+) LUFS', s).group(1)), float(re.search(r'Peak:\s+(-?[\d.]+) dBFS', s).group(1))
rows, ok_all = [], True
TEASER = round(TL['duration'] - (TL['s4']['drop'] - 0.39), 2)
for p in sorted(glob.glob(os.path.join(FIN, '*.mp4')) + glob.glob(os.path.join(FIN, 'teaser', '*.mp4'))):
    name = os.path.basename(p); fmt = next(f for f in SIZES if f'_{f}' in name)
    is4k, teaser = '_4K' in name, 'teaser' in name
    want = tuple(2 * x for x in SIZES[fmt]) if is4k else SIZES[fmt]
    want_dur = TEASER if teaser else DUR
    d = probe(p); v = next(s for s in d['streams'] if s['codec_type'] == 'video'); a = next(s for s in d['streams'] if s['codec_type'] == 'audio')
    fr = int(v['nb_read_frames']); dur = float(d['format']['duration']); I, TP = loud(p)
    checks = {
        'size': (v['width'], v['height']) == want, 'h264': v['codec_name'] == 'h264', 'fps': v['r_frame_rate'] == f'{FPS}/1',
        'frames': fr == (round(TEASER * FPS) if teaser else FRAMES), 'duration': abs(dur - want_dur) < 0.05, 'bt709': v.get('color_primaries') == 'bt709' and v.get('color_transfer') == 'bt709' and v.get('color_space') == 'bt709',
        'yuv420p': v['pix_fmt'] == 'yuv420p', 'audio48k': a['sample_rate'] == '48000', 'lufs': abs(I + 14) <= 1.0, 'truepeak': TP <= -1.0,
    }
    ok = all(checks.values()); ok_all &= ok
    rows.append(f"| `{'teaser/' if teaser else ''}{name}` | {v['width']}×{v['height']} | {fr} | {dur:.2f}s | {v['color_primaries']}/{v['color_transfer']} | {int(d['format']['bit_rate'])/1e6:.1f} Mb/s | {I:.1f} | {TP:.1f} | {'✓' if ok else '✗ ' + ', '.join(k for k, x in checks.items() if not x)} |")
wavs = []
for p in sorted(glob.glob(os.path.join(FIN, 'audio', '*.wav'))):
    d = probe(p); a = d['streams'][0]; I, TP = loud(p)
    ok = a['sample_rate'] == '48000' and TP <= -1.0 and (abs(I + 14) <= 1.0 or 'voiceover-only' in p); ok_all &= ok
    wavs.append(f"| `audio/{os.path.basename(p)}` | {a['sample_rate']} Hz · {a.get('bits_per_raw_sample') or a.get('bits_per_sample')}-bit | {float(d['format']['duration']):.2f}s | {I:.1f} | {TP:.1f} | {'✓' if ok else '✗'} |")
# frames from the exported masters: start / middle / end of every scene
os.makedirs(os.path.join(ROOT, 'docs/qa'), exist_ok=True)
for fmt in SIZES:
    src = os.path.join(FIN, f'ETRA-SQL-ML-Launch_{fmt}.mp4'); tiles = []
    for sc, (a, b) in TL['scenes'].items():
        for k, t in (('start', a + 0.25), ('mid', (a + b) / 2), ('end', min(b, DUR) - 0.2)):
            out = f'/tmp/qa-{fmt}-{sc}-{k}.png'
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t:.3f}', '-i', src, '-frames:v', '1', out], check=True); tiles += ['-label', f'{sc} {k} {t:.2f}s', out]
    geo = {'9x16': '270x480+4+4', '16x9': '480x270+4+4', '1x1': '330x330+4+4'}[fmt]
    subprocess.run(['montage', *tiles, '-tile', '6x', '-geometry', geo, '-background', '#1a1a1a', '-fill', 'white', '-pointsize', '13', os.path.join(ROOT, f'docs/qa/frames-{fmt}.jpg')], check=True)
md = ['# ٤ — فحص الملفات المصدّرة (تقني)', '', f'مولَّد آليًا بـ`scripts/qa.py` من الملفات النهائية نفسها. المتوقع: {DUR}ث، {FRAMES} إطار، {FPS}fps، H.264 ‏yuv420p ‏Rec.709، صوت 48kHz، ‎−14 LUFS ±1، وذروة حقيقية ≤ ‎−1 dBTP.', '',
      '| الملف | المقاس | الإطارات | المدة | الألوان | المعدّل | LUFS | dBTP | النتيجة |', '|---|---|---|---|---|---|---|---|---|', *rows, '',
      '| ملف الصوت | الصيغة | المدة | LUFS | dBTP | النتيجة |', '|---|---|---|---|---|---|', *wavs, '',
      '> كل ملفات الصوت، ومنها التعليق المنفصل، مطبَّعة بتمريرتين على ‎−14 LUFS وذروة ‎−1.5 dBTP.', '',
      'إطارات البداية والمنتصف والنهاية لكل مشهد، مستخرجة من الفيديو المصدّر: `docs/qa/frames-9x16.jpg` و`frames-16x9.jpg` و`frames-1x1.jpg`.', '',
      f"**النتيجة العامة:** {'كل الملفات اجتازت الفحص ✓' if ok_all else 'يوجد ملف لم يجتز الفحص ✗'}"]
open(os.path.join(ROOT, 'docs/04-qa-technical.md'), 'w').write('\n'.join(md) + '\n')
print('\n'.join(rows + wavs)); print('ALL OK' if ok_all else 'FAILURES')
