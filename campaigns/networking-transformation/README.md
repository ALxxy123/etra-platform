# ETRA — Networking Transformation · From Hesitation to Confidence

إعلان موشن جرافيك لـ**معسكر إترا لأساسيات شبكات المؤسسات** — 24.5 ثانية، 60fps، بثلاثة مقاسات مُعاد تكوينها (لا قصّ):
`ETRA-Networking-Transformation-9x16` (1080×1920، الأساسي) · `-16x9` (1920×1080) · `-1x1` (1080×1080).

مشروع مستقل عن الإعلان السابق (`../etra-labs-20s` لم يُعدَّل). يعيد استخدام الأصول الرسمية فقط: الخطوط، الشعار، رمز الريال، ولقطات واجهة المختبر الحقيقية.

## التشغيل
```bash
npm install                 # أو: cp -al ../etra-labs-20s/node_modules .
npm run studio              # Remotion Studio للمعاينة والتعديل
npm run typecheck
npm run audio               # يولّد الموسيقى والمؤثرات والمزج من config/timeline.json  (python3 + numpy + scipy)
scripts/render-all.sh       # الصورة ×3 + طبقات الترجمة الشفافة ×3 + الأغلفة (يستأنف من حيث توقف)
scripts/master.sh           # loudnorm ‎−14 LUFS + دمج الصوت + النسخ البديلة + SRT → output/.../final
python3 scripts/qa.py       # فحص الملفات النهائية + إطارات البداية/المنتصف/النهاية → docs/04-qa-technical.md
```
المتطلبات: Node 20+، ffmpeg/ffprobe، ImageMagick (`montage`) للمراجعة، Python 3 مع numpy/scipy. المتصفح يُحدَّد في `remotion.config.ts` (`REMOTION_BROWSER` للتغيير).

## الصوت (ElevenLabs)
```bash
SEEDS="137" TEXT_FILE=scripts/vo-text-directed.txt scripts/vo-generate.sh   # يولّد نسخة جديدة
scripts/vo-transcribe.sh public/audio/voiceover/lama-seed137-source.mp3     # Scribe: تحقق + طوابع الكلمات
```
المفتاح لا يُخزَّن في المستودع: يُقرأ من `ELEVENLABS_API_KEY` أو يحقنه البروكسي. الصوت والنموذج يُقرآن من `campaign.json` (Lama - Youthful · `eleven_v4`).

## البنية
```
src/
  Root.tsx                                   التراكيب: الإعلان + طبقة الترجمة + الغلاف لكل مقاس
  campaigns/networking-transformation/
    config/campaign.json                     كل المعلومات القابلة للتعديل (أسعار، عروض، تاريخ، نصوص، صوت)
    config/timeline.json                     مدد المشاهد وتوقيتات الحركة والكلمات والترجمة
    scenes/  FirstStep · Space · Progress · NextStep
    components/  LabUI · Topology · ProgressIndicator · Captions
    audio/score.py                           الموسيقى الأصلية والمؤثرات والدَّك (ducking)
  shared/{brand,motion,audio,typography,format}
public/assets/etra/{fonts,brand,ui}          أصول رسمية + لقطات الواجهة الحقيقية (states.json)
public/audio/voiceover/                      نسخ التعليق الصوتي
output/networking-transformation/            المخرجات (غير مُتتبَّعة في git)
docs/                                        التحقق · النص والستوري بورد · الفروقات · QA · ملاحظات التسليم
```

## تعديل سريع
- **سعر/عرض/تاريخ:** `config/campaign.json` ثم `scripts/render-all.sh` (احذف ملفات `.ok` في `output/.../video` لإعادة الرسم).
- **توقيت حركة:** `config/timeline.json` (بالثواني). بعد تغيير التوقيت أعد `npm run audio` لأن المؤثرات مشتقة منه.
- **نص التعليق:** غيّر `scripts/vo-text-directed.txt`، ولّد وفرّغ، ثم حدّث `words` و`captions` في `timeline.json`.

كل الحركة دالة في الزمن فقط (`useT()`)، والموسيقى مولّدة بحتميّة من التوقيتات — نفس المدخلات تعطي نفس الملف.

**ترخيص Remotion:** مجاني للأفراد والشركات حتى 3 موظفين. فوق ذلك تحتاج الشركة رخصة Company License من remotion.pro.
**الموسيقى والمؤثرات:** أصلية بالكامل، مولّدة برمجيًا في `audio/score.py` — لا عينات ولا موسيقى مرخّصة من طرف ثالث.
