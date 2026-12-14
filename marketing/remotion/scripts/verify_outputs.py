"""Measure every rendered MP4 (format, fps, duration, color tags, audio, loudness) → markdown table."""
import glob
import json
import os
import subprocess

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "output/sql-ml-practical")
rows = ["| File | Size | Video | fps | Duration | Color | Audio | Loudness (I / TP) |", "|---|---|---|---|---|---|---|---|"]
for f in sorted(glob.glob(os.path.join(OUT, "*.mp4"))):
    p = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", f], capture_output=True, text=True).stdout)
    v = next(s for s in p["streams"] if s["codec_type"] == "video")
    a = next((s for s in p["streams"] if s["codec_type"] == "audio"), None)
    color = f"{v.get('color_primaries','?')}/{v.get('color_transfer','?')}/{v.get('color_space','?')}"
    loud = "—"
    if a:
        r = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", f, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
        tail = r[r.rindex("Summary:"):]
        get = lambda k: [l for l in tail.splitlines() if k in l][0].split(":")[1].split()[0]
        loud = f"{get('I:')} LUFS / {get('Peak:')} dBTP"
    rows.append(
        f"| {os.path.basename(f)} | {os.path.getsize(f)/1e6:.1f} MB | {v['codec_name']} {v['profile']} {v['width']}×{v['height']} {v['pix_fmt']} | {v['r_frame_rate']} | "
        f"{float(p['format']['duration']):.2f} s | {color} | {(a['codec_name'] + ' ' + a['sample_rate'] + ' Hz ' + str(a['channels']) + 'ch') if a else 'none'} | {loud} |"
    )
print("\n".join(rows))
