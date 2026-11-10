# ETRA Ambassadors — Season 2 · Motion campaign

إعلان موشن جرافيك لبرنامج «سفراء إترا»، مبنيّ كمشروع قابل للتعديل وإعادة التصدير بالكامل. كل إطار يُولَّد من كود حتمي (`renderAt(t)`)، وكل صوت مركّب من الصفر، فلا عيّنات ولا موسيقى طرف ثالث.

## التسليمات

تُصدَّر إلى `out/` وهو خارج git. أُرسلت الملفات مباشرة، وتُعاد بالأمر أدناه.

| الملف | الوصف |
|---|---|
| `ETRA-Ambassadors_45s_9x16.mp4` | الرئيسي — 1080×1920، 30fps، H.264 High، AAC 320k |
| `ETRA-Ambassadors_45s_16x9.mp4` | 1920×1080، بتكوين مُعاد لا مقصوص |
| `ETRA-Ambassadors_15s_9x16.mp4` / `_16x9` | النسخة القصيرة |
| `*_no-vo.mp4` | موسيقى ومؤثرات فقط، لكل مقاس ومدة |
| `audio/*.wav` | المكساج النهائي (48kHz/24-bit، ‎−14 LUFS، ‎−1 dBTP) مع التعليق وبدونه، والتعليق وحده |
| `docs/` | البحث، والنص المعتمد، والـStoryboard، وتقرير الجودة، وملاحظات التسليم (ما لم يُنفّذ) |
| `key-visuals/` | لقطات Key Visual ولوحتا Storyboard |

## إعادة الإنتاج

```bash
cd campaigns/ambassadors-s2
node scripts/render.mjs --export-timeline work/timeline.json
python3 scripts/audio.py --cut 45 && python3 scripts/audio.py --cut 15   # music + sfx + VO mix
for c in 45 15; do for f in v h; do node scripts/render.mjs --format $f --cut $c --out work/video/$f$c.mp4; done; done
scripts/master.sh 45 mux && scripts/master.sh 15 mux                      # loudness + mux → out/
python3 scripts/qa.py                                                       # quality gates → docs/04-qa-report.md
node scripts/render.mjs --format v --cut 45 --stills 3.95,9.6,18.6,28.3,34.6,44.5 --out work/kv \
  && node scripts/render.mjs --format h --cut 45 --stills 3.95,9.6,18.6,28.3,34.6,44.5 --out work/kv \
  && python3 scripts/keyvisuals.py                                          # key visuals + storyboards
```

- معاينة حيّة: شغّل أي خادم ثابت داخل `src/` وافتح `index.html?format=v&cut=45&preview=1`.
- لقطات ثابتة: `node scripts/render.mjs --format h --cut 45 --stills 3.5,16,27 --out work/stills`.
- التوقيتات كلها في `src/timeline.js`، وهو المصدر الواحد للصورة والصوت معًا.
- سطور التعليق في `assets/vo/vo-{1..6}.wav`، مقطوعة من أخذة ElevenLabs المعتمدة (راجع `docs/02-voiceover-script.md`).

**المتطلبات:** Node 22، وPlaywright وChromium، وffmpeg، وPython 3 مع numpy وscipy (وopencv لفحص QR فقط).

## الهوية

- الألوان من `docs/DESIGN.md`: ‎`#5234B7` و‎`#9E59CD` و‎`#0C0914` و‎`#F8F7FB` و‎`#17141F`. ولون إبراز النص على الخلفية الداكنة ‎`#B682D9` هو تفتيح ٢٥٪ من ‎`#9E59CD` لغرض التباين فقط.
- الخط Thmanyah Sans، نفس ملفات المنصة.
- الشعار هو PNG الأصلي المرفق (`src/assets/etra-logo.png`) دون أي تعديل، باستثناء قصّ الهامش الشفاف حوله. والنسخة البيضاء (`etra-logo-white.png`) مأخوذة من قناة الشفافية نفسها، فالشكل والنِّسب متطابقان بكسلًا بكسلًا، وهي نسخة الهوية البيضاء التي تستعملها المنصة (`Logo variant="white"`).
