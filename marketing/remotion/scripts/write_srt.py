"""Write the Arabic SRT deliverables from src/campaigns/sql-ml-practical/config/subtitles.ts
(the same cues that are burned into the subtitled render). Run: python3 -I scripts/write_srt.py"""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = open(os.path.join(ROOT, "src/campaigns/sql-ml-practical/config/subtitles.ts"), encoding="utf-8").read()
OUT = os.path.join(ROOT, "output/sql-ml-practical")
FPS = 60


def ts(frame):
    ms = round(frame / FPS * 1000)
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def block(name):
    body = SRC[SRC.index(f"export const {name}") :]
    return body[: body.index("];")]


def write(cues, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for i, (a, b, t) in enumerate(cues, 1):
            # RLE/PDF marks keep mixed Arabic/Latin lines ordered correctly in players without bidi context
            f.write(f"{i}\n{ts(a)} --> {ts(b)}\n‫{t}‬\n\n")
    print("wrote", path, len(cues), "cues")


main = [(int(a), int(b), t) for a, b, t in re.findall(r"from: (\d+), to: (\d+), text: '([^']+)'", block("mainCues"))]
start = int(re.search(r"CUT_VO_START = (\d+)", SRC).group(1))
cut = [
    (round(start + float(a) * FPS), round(start + float(b) * FPS), t)
    for a, b, t in re.findall(r"from: c\(([\d.]+)\), to: c\(([\d.]+)\), text: '([^']+)'", block("cutCues"))
]
write(main, os.path.join(OUT, "ETRA_SQL-ML_PracticalJourney_ar.srt"))
write(cut, os.path.join(OUT, "ETRA_SQL-ML_Cutdown_15s_ar.srt"))
