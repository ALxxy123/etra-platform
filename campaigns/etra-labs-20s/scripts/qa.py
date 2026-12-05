#!/usr/bin/env python3
"""Technical quality gates for every file in out/. Writes docs/04-qa-report.md.

Checks: codec/profile/size/fps/pixel format, exact duration and frame count,
unintended black (any black stretch longer than the designed 0.5 s dips),
audio format and loudness (EBU R128 + true peak).
"""
import glob, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = None  # this ad carries no QR

def probe(f):
    j = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', f], capture_output=True, text=True).stdout)
    v = next(s for s in j['streams'] if s['codec_type'] == 'video')
    a = next((s for s in j['streams'] if s['codec_type'] == 'audio'), None)
    return j, v, a

rows, fails = [], []
for f in sorted(glob.glob(os.path.join(ROOT, 'output', 'final', '*.mp4'))):
    name = os.path.basename(f)
    j, v, a = probe(f)
    expect_d = 23.5
    expect_wh = (1080, 1920) if '9x16' in name else (1080, 1080) if '1x1' in name else (1920, 1080)
    frames = int(subprocess.run(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', f], capture_output=True, text=True).stdout.strip())
    bd = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', f, '-vf', 'blackdetect=d=0.04:pix_th=0.06', '-an', '-f', 'null', '-'], capture_output=True, text=True).stderr
    black = [(a, b) for a, b in re.findall(r'black_start:(\S+) black_end:(\S+)', bd) if float(b) - float(a) > 0.5]
    lo = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', f, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    li = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', lo)[-1]); tp = float(re.findall(r'Peak:\s+(-?[\d.]+) dBFS', lo)[-1])
    data = None
    checks = {
        'H.264 High': v['codec_name'] == 'h264' and v['profile'] == 'High',
        'size': (v['width'], v['height']) == expect_wh,
        '60 fps': v['r_frame_rate'] == '60/1',
        'yuv420p': v['pix_fmt'] == 'yuv420p',
        'frames': frames == round(expect_d * 60),
        'no black': not black,
        'AAC 48k st': a is not None and a['codec_name'] == 'aac' and a['sample_rate'] == '48000' and a['channels'] == 2,
        'loudness': -15.0 <= li <= -13.0 and tp <= -1.0,
    }
    for k, ok in checks.items():
        if not ok:
            fails.append(f'{name}: {k}')
    rows.append((name, v['width'], v['height'], frames, float(j['format']['duration']), round(int(j['format']['bit_rate']) / 1e6, 1),
                 round(os.path.getsize(f) / 1e6, 1), li, tp, data or '—', checks))

# audio deliverables
arows = []
for f in sorted(glob.glob(os.path.join(ROOT, 'output', 'final', 'audio', '*.wav'))):
    a = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', f], capture_output=True, text=True).stdout)['streams'][0]
    lo = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', f, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    li = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', lo)[-1]); tp = float(re.findall(r'Peak:\s+(-?[\d.]+) dBFS', lo)[-1])
    arows.append((os.path.basename(f), a['sample_rate'], a.get('bits_per_raw_sample') or a.get('bits_per_sample'), a['channels'], round(float(a['duration']), 2), li, tp))

md = ['# ٤ — تقرير الجودة التقنية', '', 'مولَّد آليًا بـ `scripts/qa.py` من الملفات النهائية في `output/final/`.', '',
      '| الملف | المقاس | الإطارات | المدة | Mbps | MB | LUFS | dBTP | الفحوص |', '|---|---|---|---|---|---|---|---|---|']
for r in rows:
    name, w, h, fr, d, br, mb, li, tp, qr, ch = r
    md.append(f'| `{name}` | {w}×{h} | {fr} | {d:.2f}s | {br} | {mb} | {li} | {tp} | {"✓ كلها" if all(ch.values()) else "✗ " + ", ".join(k for k, ok in ch.items() if not ok)} |')
md += ['', 'الفحوص لكل ملف: H.264 High · المقاس الصحيح (9:16 = 1080×1920، 16:9 = 1920×1080، 1:1 = 1080×1080) · 60fps ثابت · yuv420p · عدد الإطارات = المدة × 60 · لا سواد غير مقصود (أي سواد أطول من 0.5ث؛ الانتقالات المصممة أقصر) · AAC 48kHz ستيريو · ‎−14 ±1 LUFS وTrue peak ≤ ‎−1 dBTP.', '']
if arows:
    md += ['## ملفات الصوت', '', '| الملف | Hz | bit | قنوات | المدة | LUFS | dBTP |', '|---|---|---|---|---|---|---|']
    md += [f'| `{n}` | {sr} | {b} | {c} | {d}s | {li} | {tp} |' for n, sr, b, c, d, li, tp in arows]
md += ['', '**النتيجة:** ' + ('كل البوابات التقنية ناجحة.' if not fails else 'فشل: ' + '; '.join(fails)), '']
open(os.path.join(ROOT, 'docs', '04-qa-report.md'), 'w').write('\n'.join(md))
print('\n'.join(md))
sys.exit(1 if fails else 0)
