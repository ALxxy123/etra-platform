# ETRA Graphic Design Bootcamp — Motion campaign

إعلان ٤٥ث لمعسكر إترا للتصميم الجرافيكي، بطله نقطة بنفسجية حيّة تبني عالم التصميم أمام المشاهد. كل إطار يُولَّد بكود حتمي (`renderAt(t)`)، والشخصية والأنيميشن والموسيقى والمؤثرات كلها أصلية ومصنوعة لهذا المشروع.

| | |
|---|---|
| الاستراتيجية والبحث | `docs/01-strategy.md` (المصدر: `docs/source-bootcamp-api-2026-11-20.json`) |
| النص الصوتي ونصوص الشاشة | `docs/02-script.md` |
| Storyboard والتوجيه الفني | `docs/03-storyboard-and-art-direction.md` + `key-visuals/storyboard-*.png` |
| تقرير الجودة | `docs/04-qa-report.md` (مولَّد آليًا) |
| التسليم وما ينقص | `docs/05-delivery-notes.md` |

## إعادة الإنتاج

```bash
cd campaigns/graphic-design-bootcamp
node scripts/render.mjs --export-timeline work/timeline.json
python3 scripts/audio.py                                   # موسيقى + مؤثرات (+ التعليق إن وُجد في assets/vo)
for f in v h s; do node scripts/render.mjs --format $f --out work/video/${f}45.mp4; done   # 9:16 · 16:9 · 1:1
scripts/master.sh mux                                      # ‎−14 LUFS / ‎−1 dBTP + دمج → out/
python3 scripts/qa.py                                      # بوابات الجودة → docs/04-qa-report.md
# key visuals:
for f in v h s; do node scripts/render.mjs --format $f --stills 0.95,5.2,9.4,12.6,19.4,21.3,26.4,30.0,35.8,44.6 --out work/kv; done && python3 scripts/keyvisuals.py
```

- **التعليق الصوتي** (بعد توليده): `python3 scripts/vo_cut.py <take.mp3>`، ثم `audio.py` و`master.sh mux`.
- **معاينة حيّة:** خادم ثابت داخل `src/` ثم `index.html?format=v&preview=1`.
- **التوقيتات** كلها (المشاهد، والتعليق، و١٠٠ مؤثر صوتي، وأقسام الموسيقى) في `src/timeline.js`.

**المتطلبات:** Node 22 + Playwright/Chromium + ffmpeg + jq، وPython 3 مع numpy وscipy وPillow وsegno (وopencv لفحص QR).

## الهوية

ألوان إترا (‎#5234B7، ‎#9E59CD، ‎#0C0914، ‎#F8F7FB، ‎#17141F) وخط Thmanyah والشعار الأصلي. والنسخة البيضاء من الشعار مأخوذة من قناة الشفافية نفسها. ألوان «أعمال المتدرب» تظهر داخل التصاميم المبنية فقط. ورمز الريال هو الرمز الرسمي من `apps/web/public/saudi-riyal-symbol.svg` بلون أبيض.
