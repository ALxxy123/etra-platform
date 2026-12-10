# ETRA — Official Bootcamp Launch · FROM DATA TO INTELLIGENCE · من البيانات إلى الذكاء

إعلان الإطلاق الرسمي لـ**معسكر إترا | SQL التطبيقي: من قواعد البيانات إلى نماذج التعلم الآلي**.
- **المدة والمواصفات:** 35 ثانية، 60fps، H.264، Rec.709، صوت 48kHz.
- **المقاسات:** ثلاثة، كل واحد مُعاد تكوينه وليس مقصوصًا. التركيب الرئيسي `ETRA-SQL-ML-OfficialLaunch` (9:16، 1080×1920)، ومعه `-16x9` (1920×1080) و`-1x1` (1080×1080). وتوجد نسخة 4K عمودية (2160×3840).

الفكرة عالم بيانات واحد متصل، تتحرك فيه الكاميرا بمنظور حقيقي:

خلية → جدول → قاعدة بيانات → استعلام SQL → بيانات مجهّزة → نموذج تعلم آلي → إطلاق المعسكر

البيانات اصطناعية. الاستعلام صحيح، ونتيجته المعروضة هي ناتجه الفعلي (`scripts/check-sql.py`). مشروع مستقل؛ لم تُعدَّل أي حملة سابقة.

## التشغيل
```bash
npm install                        # أو: cp -al ../five-day-roadmap/node_modules .
npm run studio                     # Remotion Studio للمعاينة والتعديل
npm run typecheck
python3 scripts/check-sql.py       # يشغّل الاستعلام المعروض على SQLite ويطابق النتيجة والميزة المشتقة
python3 scripts/build-timeline.py  # يبني config/timeline.json من طوابع كلمات التعليق
npm run audio                      # الموسيقى والمؤثرات والدَّك والمزجات (python3 + numpy + scipy)
scripts/render-all.sh              # الصورة ×3 + طبقات الترجمة الشفافة ×3 + الأغلفة (يستأنف من حيث توقف)
scripts/master.sh                  # loudnorm ‎−14 LUFS + دمج الصوت + النسخ البديلة + SRT → output/sql-ml-launch/final
scripts/extras.sh                  # النسخة التشويقية ×3 + إطارات إعلانية بدقة كاملة + نسخة 4K
python3 scripts/qa.py              # فحص الملفات النهائية + إطارات المراجعة → docs/04-qa-technical.md
SCALE=1 node scripts/stills.mjs 9x16 3.3,20.35 work/stills   # لقطات من أي لحظة (9x16|16x9|1x1|all)
```
المتطلبات:
- Node 20+.
- ffmpeg وffprobe.
- ImageMagick (`montage`)، للمراجعة.
- Python 3 مع numpy وscipy.

يُحدَّد المتصفح في `remotion.config.ts`، ويمكن تغييره بـ`REMOTION_BROWSER`. الإخراج يستخدم CSS 3D، ويعمل بـ`--gl=swangle` المضبوط في الإعدادات.

## الصوت (ElevenLabs)
```bash
SEEDS="59" scripts/vo-generate.sh                                        # النص الموجَّه: scripts/vo-text-directed.txt
scripts/vo-transcribe.sh public/audio/voiceover/lama-seed59-source.mp3 docs/vo-seed59-transcript.json
python3 scripts/vo-edit.py                                               # صمت 0.6ث قبل الكشف فقط (بلا تسريع) → vo-lama-final.wav
```
- الصوت **Lama - Youthful** بنموذج `eleven_v4`، ويُقرأ المعرّف والنموذج من `campaign.json`.
- المفتاح لا يُخزَّن في المستودع: يُقرأ من `ELEVENLABS_API_KEY` أو يحقنه البروكسي.

## البنية
```
src/
  Root.tsx                                  التراكيب: الإعلان + طبقة الترجمة + الغلاف لكل مقاس
  campaigns/sql-ml-launch/
    CinematicLaunchComposition.tsx          التركيب الرئيسي
    Cover.tsx                               الأغلفة
    config/campaign.json                    ملف الإعدادات المركزي
    config/timeline.json                    مولَّد: توقيت كل حركة وكل مؤثر والكلمات والترجمة
    config/dataset.ts                       البيانات الاصطناعية والاستعلام ونتيجته وسحابة النقاط
    config/layout.ts                        مواضع العالم ولقطات الكاميرا والنصوص لكل مقاس
    animations/projection.ts                كاميرا واحدة لـCSS 3D وللإسقاط في SVG
    animations/camera.ts                    مسار الكاميرا، واللقطة الواسعة المحسوبة رقميًا (fitWide)
    animations/tableGeom.ts                 هندسة الجداول
    components/  CinematicCamera · DataCell · ProceduralDataGrid · RelationalTable · DatabaseRelationship
                 DatabaseWorld · SQLQueryEditor · QueryExecutionAnimation · DataTransformation · DataPointCloud
                 MachineLearningVisualization · SceneText · ETRABrandReveal · BootcampLaunchTitle
                 CampaignEndCard · VoiceoverSyncController · Captions
    audio/score.py                          موسيقى ومؤثرات أصلية ودَك
  shared/{brand,motion,audio,typography,format}
public/assets/etra/{fonts,brand}            أصول الهوية الرسمية
public/audio/voiceover/                     المحاولات الثلاث والنسخة النهائية
public/audio/mix/mix_full.wav               المزج المُعتمد للمعاينة في Studio
output/sql-ml-launch/                       المخرجات (غير مُتتبَّعة في git)
docs/                                       التحقق · النص والستوري بورد · الفروقات · QA · ملاحظات التسليم
```

`campaign.json` يحتوي: Campaign ID، والاسم، والرابط، وحالة التسجيل، والتاريخ، والمدة، والساعات، والسعران، والعروض، والمدرب (غير معروض)، والمنهج، والتقنيات، وVoice ID، والسكربت، والألوان، والمقاسات، وFPS.

## تعديل سريع
- **سعر أو عرض أو تاريخ أو حالة التسجيل:** عدّل `campaign.json` فقط، ولا حاجة لتعديل التصميم. ثم احذف ملفات `.ok` المعنية في `output/sql-ml-launch/video`، وشغّل `render-all.sh` ثم `master.sh` ثم `extras.sh`.
- **إغلاق التسجيل:** غيّر `registration.label` و`cta`، مثلًا إلى «ترقّب التسجيل» و«اكتشف المعسكر»، وعدّل جملة «سجّل الحين» في التعليق.
- **توقيت:** عدّل الإزاحات في `scripts/build-timeline.py`، ثم `npm run audio`.
- **البيانات أو الاستعلام:** عدّل `config/dataset.ts`، ثم شغّل `python3 scripts/check-sql.py`، فهو يرفض أي نتيجة لا يُنتجها الاستعلام فعلًا.

كل الحركة دالة في رقم الإطار فقط (`useT()`)، بلا `setTimeout` ولا وقت حقيقي. والموسيقى مولّدة بحتمية من التوقيتات.

**ترخيص Remotion:** مجاني للأفراد والشركات حتى 3 موظفين، وما فوق ذلك يحتاج Company License من remotion.pro.
**الموسيقى والمؤثرات:** أصلية بالكامل، مولّدة برمجيًا، بلا عينات ولا موسيقى طرف ثالث.
