# ETRA — Labs 20s · إعلان معسكر أساسيات شبكات المؤسسات

إعلان موشن جرافيك (23.5ث، 60fps) بثلاثة مقاسات، كل مقاس **مُعاد تكوينه** وليس مقصوصًا: 9:16 و16:9 و1:1. مبني بـ**Remotion + React + TypeScript**، وكل حركة محسوبة من رقم الإطار، فالمعاينة والتصدير متطابقان.

الفكرة: **من المعرفة إلى التطبيق**. مصطلحات محفوظة تتجمع في شبكة، ثم ينقطع رابط فيها. من نقطة الانقطاع تخرج نافذة **مختبر إترا الحقيقي**، وفيها تشخيص العطل وإصلاحه بأوامر Cisco فعلية حتى 100/100. بعدها تُبنى شبكة مؤسسة Three-Tier، وتنتهي الشبكة في هوية إترا والسعر والتسجيل.

## الملفات النهائية (`output/final/`)

| الملف | |
|---|---|
| `ETRA-Labs_9x16.mp4` | الأساسي: 1080×1920، ‏60fps، H.264، AAC 48kHz |
| `ETRA-Labs_16x9.mp4` | أفقي 1920×1080 |
| `ETRA-Labs_1x1.mp4` | مربع 1080×1080 |
| `*_no-music.mp4` | بدون موسيقى (التعليق والمؤثرات) |
| `*_no-voiceover.mp4` | بدون تعليق صوتي (الموسيقى والمؤثرات) |
| `audio/ETRA-Labs_voiceover-only.wav` | التعليق الصوتي منفصلًا (48kHz/24-bit) |
| `audio/*_mix_*.wav` | المكساجات الثلاثة بعد الماستر (‎−14 LUFS) |
| `covers/cover_{9x16,16x9,1x1}.png` | صور الغلاف |

## التشغيل وإعادة التصدير

```bash
cd campaigns/etra-labs-20s
npm install
npm run studio                          # معاينة وتعديل تفاعلي في Remotion Studio
python3 src/audio/audio.py              # الموسيقى + المؤثرات + المكساجات (من نفس timeline.json)
scripts/render-all.sh                   # يصدّر المقاسات الثلاثة (فيديو بلا صوت) إلى output/video
scripts/master.sh                       # ماستر الصوت ‎(−14 LUFS)‎ ودمج كل نسخة → output/final
python3 scripts/qa.py                   # الفحص التقني → docs/04-qa-report.md
npx remotion still src/index.ts Cover-9x16 output/final/covers/cover_9x16.png
```

**المتطلبات:** Node 22، وffmpeg وjq، وPython 3 مع numpy وscipy. يستخدم المشروع Chromium الموجود في البيئة (`remotion.config.ts`)، ويمكن تغييره بمتغير `REMOTION_BROWSER`.

## أين تعدّل ماذا (دون إعادة بناء المشروع)

| تريد تغيير… | الملف |
|---|---|
| النصوص والسعر والعروض والرابط | `src/config/campaign.ts` |
| توقيت المشاهد والكلمات والأوامر والمؤثرات | `src/config/timeline.json` (تقرؤه المشاهد و`audio.py` معًا) |
| الألوان والخطوط والمنحنيات | `src/brand/tokens.ts` |
| الشعار ورمز الريال | `public/brand/` (متجهات رسمية من المنصة) |
| الصوت | أخذة ElevenLabs في `public/voiceover/`. لتغيير النص: ولّد أخذة جديدة، وفرّغها بـScribe، وانقل أزمنة الكلمات إلى `timeline.json` (`words`) |
| لقطات الواجهة | `scripts/capture-lab.mjs` (يحتاج نسخة من `main` وخادم المعاينة `scripts/network-live/start_ui.mjs`) |

## البنية

```
src/
  config/      campaign.ts (النصوص والعروض) · timeline.json (كل التوقيتات)
  brand/       tokens.ts (هوية إترا)
  animations/  motion.ts (منحنى الهوية، springs، keyframes)
  components/  core.tsx (الخطوط، الطباعة الحركية RTL، الخلفيات، الشعار، الريال) · LabScreen.tsx (الواجهة الحقيقية)
  scenes/      Hook · Lab · Build · CTA
  compositions/ Ad.tsx (مقاس واحد = تكوين واحد) · Cover.tsx
  audio/       audio.py (موسيقى أصلية ومؤثرات مولّدة بالكود ومكساج)
public/  fonts · brand · ui (لقطات الواجهة الحقيقية) · voiceover · music
docs/    التحقق، والنص والـStoryboard، والمراجعة، وتقرير الجودة، والتسليم
```

**ترخيص Remotion:** مجاني للأفراد والشركات حتى 3 موظفين. فوق ذلك تحتاج الشركة رخصة Company License من remotion.pro.
