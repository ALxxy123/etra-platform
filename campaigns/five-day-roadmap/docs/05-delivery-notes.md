# ٥ — ملاحظات التسليم

كل الملفات النهائية في `output/five-day-roadmap/final/`. لا تُرفع إلى git لحجمها، وتُعاد بتشغيل `render-all.sh` ثم `master.sh`.

| # | الملف | الاستخدام |
|---|---|---|
| 1 | `ETRA-FiveDay-Roadmap_9x16.mp4` | الأساسي: Reels وTikTok وShorts وStories وSnapchat |
| 2 | `ETRA-FiveDay-Roadmap_16x9.mp4` | YouTube وX وLinkedIn والموقع |
| 3 | `ETRA-FiveDay-Roadmap_1x1.mp4` | منشورات Instagram وFacebook وLinkedIn |
| 4 | `*_no-music.mp4` (×3) | تعليق ومؤثرات بلا موسيقى، لاستخدام صوت ترند المنصة |
| 5 | `*_no-voiceover.mp4` (×3) | موسيقى ومؤثرات بلا تعليق |
| 6 | `*_subtitled-ar.mp4` (×3) | ترجمة عربية محروقة للتشغيل الصامت |
| 7 | `subtitles/ETRA-FiveDay-Roadmap_ar.srt` | للرفع كترجمة منفصلة (UTF-8) |
| 8 | `audio/ETRA-FiveDay-Roadmap_voiceover-only.wav` والمزجات الثلاثة | 48kHz، 24-bit |
| 9–10 | `covers/cover_9x16.png` و`cover_16x9.png` (و`cover_1x1.png`) | الأغلفة |
| 11 | مجلد `campaigns/five-day-roadmap` كاملًا | مشروع Remotion قابل للتعديل |
| 12 | `src/campaigns/five-day-roadmap/config/campaign.json` و`timeline.json` و`layout.ts` | إعدادات الحملة |
| 13 | `docs/04-qa-report.md` و`docs/04-qa-technical.md` و`docs/qa/` | تقرير الجودة |
| 14 | `README.md` | التشغيل والتعديل والتصدير |

- **المواصفات:** 28 ثانية، 60fps، H.264 High بـyuv420p وRec.709 موسوم بالكامل، AAC بـ256k و48kHz، ‎−14 LUFS، وذروة لا تتجاوز ‎−1 dBTP.
- **المدة:** 28 ثانية، وهي الحد الأقصى المسموح. التعليق بسرعته الطبيعية ينتهي عند الثانية 27.0، وبطاقة النهاية تظهر من 22.1 حتى 28.0 (قرابة 6 ثوانٍ). لم يُسرَّع الصوت؛ مُدِّد الفيديو بدلًا من ذلك كما يسمح البريف.
- **قبل النشر:** المعلومات محققة بتاريخ 9 ديسمبر 2026 (السعر، والعرضان، وتاريخ البدء، والخطة اليومية). إن تغيّر شيء منها فعدّل `campaign.json` وأعد التصدير.
- **«المقاعد محدودة» غير معروضة:** المعسكر بلا سقف مقاعد في بيانات المنصة. القيمة `seatsLimited: false` في `campaign.json` توثيق فقط؛ إن حُدِّدت سعة لاحقًا فيلزم إضافة العبارة إلى `CampaignEndCard.tsx`.
- **العروض:** يظهر الخصمان منفصلين، ولا يُفترض الجمع بينهما.
- **على المنصة (خارج الفيديو):** انظر ملاحظة Packet Tracer في `docs/01-verification.md`.
- مفتاح ElevenLabs لا يظهر في أي ملف أو سجل أو مخرج.
