# ETRA — The Next Experience

إعلان إطلاق ميزتين: **إهداء المعسكرات** و**تثبيت تطبيق إترا (PWA)**. ‏50ث + نسخة 15ث، بمقاس 9:16. كل إطار يُولَّد بكود حتمي (`renderAt(t)`)، والواجهات داخل الهاتف لقطات حقيقية من etra.sa.

| | |
|---|---|
| التحقق والمعالجة الإبداعية | `docs/01-verification-and-treatment.md` |
| النص والـStoryboard | `docs/02-script-and-storyboard.md` |
| تقرير الجودة | `docs/04-qa-report.md` (مولَّد آليًا) |
| التسليم وما لم يُنفّذ | `docs/05-delivery-notes.md` |
| تفريغات التعليق بأزمنة الكلمات | `docs/vo-*-transcript.json` |

## إعادة الإنتاج

```bash
cd campaigns/etra-next
node scripts/capture-ui.mjs && node scripts/capture-boxes.mjs     # لقطات etra.sa الحقيقية + إحداثيات الأزرار
python3 scripts/build.py                                          # يجمّع src/index.html من القالب والمكتبة
node scripts/render.mjs --export-timeline work/timeline.json
python3 scripts/audio.py 50 && python3 scripts/audio.py 15        # موسيقى + مؤثرات + تعليق
node scripts/render.mjs --cut 50 --out work/video/v50.mp4
node scripts/render.mjs --cut 15 --out work/video/v15.mp4
scripts/master.sh 50 mux && scripts/master.sh 15 mux              # ‎−14 LUFS / ‎−1 dBTP → out/
python3 scripts/qa.py
```

- **التعليق:** نفس صوت زياد (`pNGUEZc2WLum9bjP611g`، ‏`eleven_v4`) عبر ElevenLabs API، بمفتاح محفوظ كـNetwork Secret في بيئة `etra-platform`. القص يتم بـ`scripts/vo_cut.py` (‏`VO_LINES`/`VO_PREFIX`).
- **التوقيتات:** كلها في `src/timeline.js`. النسخة القصيرة تعيد استخدام المشاهد بـtime-warp، ومؤثراتها مشتقة آليًا من نسخة 50ث.
- **المتطلبات:** Node 22 + Playwright/Chromium + ffmpeg + jq، وPython 3 مع numpy وscipy وPillow.
