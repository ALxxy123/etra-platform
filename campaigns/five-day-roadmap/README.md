# ETRA — Campaign 03 · THE FIVE-DAY ROADMAP · خمسة أيام تصنع الفرق

إعلان موشن جرافيك لـ**معسكر إترا لأساسيات شبكات المؤسسات**: 28 ثانية، 60fps، ثلاثة مقاسات مُعاد تكوينها (لا قصّ).
التركيب الرئيسي `ETRA-Networking-FiveDay-Roadmap` (9:16، 1080×1920)، و`-16x9` (1920×1080)، و`-1x1` (1080×1080).

عالم واحد متصل: خريطة طريق عمودية تتابعها الكاميرا من الأعلى إلى الأسفل عبر خمس محطات، بلا انتقالات تقليدية. تنتهي الرحلة بشبكة Three-Tier متساوية القياس (isometric) تُبنى طبقةً طبقة، ثم تبتعد الكاميرا لتكشف الخريطة كاملة خلف بطاقة النهاية.

المشروع مستقل؛ لم يُعدَّل `../etra-labs-20s` ولا `../networking-transformation`. الأصول الرسمية المستخدمة فقط: الخطوط، والشعار، ورمز الريال، ولقطات واجهة المختبر الحقيقية.

## التشغيل
```bash
npm install                        # أو: cp -al ../networking-transformation/node_modules .
npm run studio                     # Remotion Studio للمعاينة والتعديل
npm run typecheck
python3 scripts/build-timeline.py  # يبني config/timeline.json من طوابع كلمات التعليق (vo-words.json)
npm run audio                      # الموسيقى والمؤثرات والدَّك والمزجات من timeline.json  (python3 + numpy + scipy)
scripts/render-all.sh              # الصورة ×3 + طبقات الترجمة الشفافة ×3 + الأغلفة (يستأنف من حيث توقف)
scripts/master.sh                  # loudnorm ‎−14 LUFS + دمج الصوت + النسخ البديلة + SRT → output/five-day-roadmap/final
python3 scripts/qa.py              # فحص الملفات النهائية + إطارات المراجعة → docs/04-qa-technical.md
node scripts/stills.mjs 9x16 6.9,19.8 work/stills   # لقطات ثابتة سريعة (9x16|16x9|1x1|all)
```
المتطلبات: Node 20+، وffmpeg/ffprobe، وImageMagick (`montage`) للمراجعة، وPython 3 مع numpy وscipy. يُحدَّد المتصفح في `remotion.config.ts` (غيّره بـ`REMOTION_BROWSER`).

## الصوت (ElevenLabs)
```bash
SEEDS="59" scripts/vo-generate.sh                                   # نسخة جديدة (النص في scripts/vo-text-directed.txt)
scripts/vo-transcribe.sh public/audio/voiceover/lama-seed59-source.mp3   # Scribe: تحقق من النص + طوابع الكلمات
python3 scripts/vo-edit.py                                          # يبني vo-lama-final.wav ويحدّث vo-words.json
```
- الصوت **Lama - Youthful** بنموذج `eleven_v4`، ويُقرأ المعرّف والنموذج من `campaign.json`.
- المفتاح لا يُخزَّن في المستودع: يُقرأ من `ELEVENLABS_API_KEY` أو يحقنه البروكسي.
- التحرير يقصّر الصمت بين الجمل فقط، ولا يسرّع الكلام. التفاصيل في `docs/01-verification.md`.

## البنية
```
src/
  Root.tsx                                  التراكيب: الإعلان + طبقة الترجمة + الغلاف لكل مقاس
  campaigns/five-day-roadmap/
    config/campaign.json                    كل ما يُعدَّل: السعر، والعروض، والتاريخ، والنصوص، والألوان، والصوت، والمقاسات
    config/timeline.json                    مولَّد: الكاميرا، وحالات العقد، وتوقيت كل حركة، والكلمات، والترجمة
    config/layout.ts                        هندسة العالم لكل مقاس (مواضع المحطات، ونقاط تركيز الكاميرا، والتقريب)
    animations/camera.ts                    مسار الكاميرا: انتقال بين نقاط التركيز، دفع خفيف، وسحب للخلف إلى الخريطة
    scenes/  Hook · Day01Foundations · Day02IPSubnetting · Day03VLAN · Day04RoutingSecurity · Day05EnterpriseNetwork
    components/  RoadmapWorld · CinematicCamera · RoadmapTimeline · TimelineNode · DayIndicator · StationTitle
                 LabUI · Devices · DataPacketAnimation · NetworkTopology3D · ETRABrandReveal · CampaignEndCard
                 AudioSyncController · Captions
    audio/score.py                          موسيقى أصلية بطبقة جديدة لكل محطة، ومؤثرات، ودَك
  shared/{brand,motion,audio,typography,format}
public/assets/etra/{fonts,brand,ui}         أصول رسمية + لقطات الواجهة الحقيقية (states.json)
public/audio/voiceover/                     نسخ التعليق والنسخة النهائية vo-lama-final.wav
output/five-day-roadmap/                    المخرجات (غير مُتتبَّعة في git)
docs/                                       التحقق · النص والستوري بورد · الفروقات · QA · ملاحظات التسليم
```

### أسماء المكوّنات وأرقام الأيام على الشاشة
أسماء المكوّنات مأخوذة من البريف، لكن المحتوى المعروض يتبع **خطة المعسكر الرسمية** (`docs/01-verification.md`):

| المحطة على الشاشة | العنوان | المكوّن |
|---|---|---|
| 01 | أساسيات الشبكات وعناوين IP | `Day01Foundations` (المختبر الحقيقي) + `IPSubnetting` من `Day02IPSubnetting` |
| 02 | تقسيم الشبكة | `Day03VLAN` |
| 03 | التوجيه | `Day04RoutingSecurity part="routing"` |
| 04 | استقرار الشبكة وحمايتها | `Day04RoutingSecurity part="security"` (STP · PortFast · BPDU Guard) |
| 05 | مشروع شبكة مؤسسات متكامل | `Day05EnterpriseNetwork` + `NetworkTopology3D` |

## تعديل سريع
- **سعر أو عرض أو تاريخ:** عدّل `config/campaign.json`، واحذف ملفات `.ok` المعنية في `output/five-day-roadmap/video`، ثم شغّل `scripts/render-all.sh` و`scripts/master.sh`.
- **توقيت حركة:** عدّل الإزاحات في `scripts/build-timeline.py` وأعد تشغيله، ثم `npm run audio`؛ فالمؤثرات والموسيقى مشتقة من التوقيت.
- **نص التعليق:** غيّر `scripts/vo-text-directed.txt`، ثم ولّد وفرّغ وحرّر، ثم أعد `build-timeline.py`.
- **مقاس جديد:** أضف عنصرًا إلى `compositions` في `campaign.json` وهندسة له في `layout.ts`.

كل الحركة دالة في رقم الإطار فقط (`useT()`)، بلا `setTimeout` ولا وقت حقيقي. والموسيقى مولّدة بحتميّة من التوقيتات، فنفس المدخلات تعطي نفس الملف.

**ترخيص Remotion:** مجاني للأفراد والشركات حتى 3 موظفين، وما فوق ذلك يحتاج رخصة Company License من remotion.pro.
**الموسيقى والمؤثرات:** أصلية بالكامل، مولّدة برمجيًا في `audio/score.py`، بلا عينات ولا موسيقى مرخّصة من طرف ثالث.
