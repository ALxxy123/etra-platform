# ETRA — معسكر إترا لأساسيات شبكات المؤسسات

إعلان سينمائي (68ث + نسخة 15ث) لمعسكر الشبكات، ورسالته: **مختبرات حقيقية تتجاوز المحاكاة**. كل إطار يُولَّد بكود حتمي (`renderAt(t)`) بـ60fps، والمشهد الرئيسي يعرض **واجهة مختبر Cisco الحقيقية** من كود المنصة، بتمرين المعسكر الحقيقي «اليوم 5 أ · الجار الغائب».

| | |
|---|---|
| التحقق من المحتوى والمعالجة | `docs/01-verification-and-treatment.md` |
| النص والـStoryboard | `docs/02-script-and-storyboard.md` |
| المراجعة (مخرج، موشن، تسويق، مهندس شبكات) | `docs/03-review.md` |
| تقرير الجودة التقنية | `docs/04-qa-report.md` (مولَّد آليًا) |
| التسليم وما يحتاج قرارًا | `docs/05-delivery-notes.md` |
| تفريغات التعليق بأزمنة الكلمات | `docs/vo-*-transcript.json` |

## إعادة الإنتاج

```bash
cd campaigns/etra-networking
# 1) لقطات الواجهة الحقيقية: من نسخة من main، شغّل خادم المعاينة ثم الالتقاط
(cd <main-checkout> && node scripts/network-live/start_ui.mjs) &
node scripts/capture-lab.mjs <main-checkout> h && node scripts/capture-lab.mjs <main-checkout> v
# 2) الصوت: قائمة المؤثرات مشتقة من الحركة نفسها
node scripts/render.mjs --cut 68 --export-cues work/cues-68.json && node scripts/render.mjs --cut 15 --export-cues work/cues-15.json
python3 scripts/audio.py 68 && python3 scripts/audio.py 15
# 3) الصورة
node scripts/render.mjs --format h --cut 68 --dpr 2 --out work/video/h68.mp4   # 3840×2160
node scripts/render.mjs --format v --cut 68 --out work/video/v68.mp4            # 1080×1920
node scripts/render.mjs --format v --cut 15 --out work/video/v15.mp4
node scripts/render.mjs --format h --cut 15 --out work/video/h15.mp4
# 4) الماستر والدمج والفحص
scripts/master.sh 68 mux && scripts/master.sh 15 mux
python3 scripts/qa.py
```

- **المشروع قابل للتعديل بالكامل:** كل التوقيتات في `src/timeline.js` (المشاهد وأماكن سطور التعليق والأقسام الموسيقية)، وكل المشاهد في `src/index.html` (نصوص الشاشة في استدعاءات `say(...)`، وحركة كاميرا المختبر في `LABCAM_H`/`LABCAM_V`، والأوامر وتوقيت كتابتها في `LAB_STEPS`). وأي تعديل في الحركة ينعكس تلقائيًا على المؤثرات الصوتية.
- **التعليق:** صوت زياد (`pNGUEZc2WLum9bjP611g`، ‏`eleven_v4`) عبر ElevenLabs API، والأخذات الأصلية في `assets/vo/elevenlabs-*-source.mp3`، والقص بـ`VO_LINES=13 VO_PREFIX=vo python3 scripts/vo_cut.py <take> <bounds>`.
- **المتطلبات:** Node 22 + Playwright/Chromium + ffmpeg + jq، وPython 3 مع numpy وscipy وPillow.
