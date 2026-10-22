# استجابة لتقرير PalmX (2026-10-22) — الأداء والتشديد الأمني

التقرير فحص خارجي محدود (58 فحصاً: 36 Observed، 4 Review، 18 Inconclusive)، وليس اختبار اختراق. نتائج Observed ليست ثغرات. هذه الوثيقة تسجّل ما قيس وما نُفِّذ وما يحتاج تحققاً يدوياً. الإصدار: **1.44.0**. الأساس: `origin/main` عند 1.43.2 (مطابق للإنتاج الحيّ وقت القياس: `/api/health` ← `1.43.2`).

## 1. منهجية القياس

- **أداة:** Lighthouse 13.5.0 (إعدادات افتراضية: محاكاة جوال Slow-4G مع CPU ×4، وسطح مكتب)، Chrome headless، جهاز واحد.
- **الحيّ (etra.sa):** 3 تشغيلات لكل نمط، الوسيط. للمقارنة مع PalmX فقط؛ لا تُقارَن بقياسات الحزام.
- **حزام الاختبار (A/B):** بناء إنتاجي لـ`apps/web/out` يُقدَّم بما يقدّمه الخادم فعلاً (HTML `no-cache`، `_next/static` غير قابل للتغيير، brotli)، مع بيانات API العامة مسجَّلة من الإنتاج (قراءة فقط) وتأخير خادم ثابت يقارب الحيّ (HTML ‏300ms، API ‏250ms). الصور الحقيقية من `files.etra.sa`. **الحزام نفسه قبل وبعد.** ليس بيئة الإنتاج الحقيقية (لا Cloudflare/Bunny) فالأرقام المطلقة تختلف عن الحيّ، والمقارنة النسبية هي المعتمدة.
- **الجوال:** 7 تشغيلات لكل جانب **متناوبة** (أساس/نهائي بالتبادل) على جهاز هادئ. **سطح المكتب:** 5 تشغيلات لكل جانب (غير متناوبة؛ الأساس في نافذة والنهائي في أخرى).
- ⚠️ ضاعت الملفات الخام للقياسات (مجلد مؤقت مُسح خارجياً أثناء الجلسة)؛ الأرقام أدناه منقولة من مخرجات الجلسة نفسها. أعد القياس بسكربت `scripts/measure-web-bundle.mjs` أو Lighthouse عند الحاجة.

## 2. الأداء: قبل وبعد

### الحيّ (etra.sa، قبل أي تعديل، وسيط 3)
| المقياس | PalmX | قياسنا |
|---|---|---|
| Mobile Lighthouse | 66 | 62 |
| Desktop Lighthouse | 79 | 71 |
| Mobile LCP | 9.88s | 11.19s |
| Desktop LCP | 1.90s | 3.33s |
| Mobile FCP | 1.96s | 2.83s |
| Mobile TBT | 76ms | 189ms |
| Mobile CLS | 0.019 | 0.019 |
| Desktop CLS | — | 0.084 |
| unused JavaScript (جوال) | 910ms | 900ms |

### الحزام (بناء إنتاجي، قبل ← بعد)
| المقياس | قبل | بعد | ملاحظة |
|---|---|---|---|
| Mobile Lighthouse (وسيط 7، متناوب) | 71 | **74** | هدف 85+ **لم يتحقق** |
| Mobile LCP | 9.31s | **7.87s** | |
| Mobile FCP | 1.84s | 1.82s | بلا تغيير |
| Mobile Speed Index | 3.52s | **2.70s** | |
| Mobile TBT | 92ms | **76ms** | |
| Mobile CLS | 0.019 | **0** | |
| Desktop Lighthouse (وسيط 5) | 87 | **96** | هدف 90+ تحقق |
| Desktop LCP | 2.15s | **1.39s** | |
| Desktop FCP | 0.456s | 0.457s | |
| Desktop CLS | 0.084 | **0.007** | |
| JS الأولي (brotli) | 259.8KB | **157.3KB** | −102KB |

أثر كل تغيير على سطح المكتب (5 تشغيلات لكل خلية، نفس نافذة القياس): بدون preload ‏89 / LCP ‏2.18s ← preload الصور **96 / 1.39s** ← preload الـAPI وحده 92 / 1.88s ← الاثنان 96 / 1.33s (فاخترت الصور فقط).

## 3. تحليل الجذر (LCP)

- **عنصر LCP** على الجوال: `a.home-showcase__card > img` — غلاف معسكر 1672×941 (≈186KB) يُعرض بعرض ~262px، في البطاقة الثانية التي كانت `loading="lazy"`.
- **تفكيك LCP (سطح المكتب الحيّ):** TTFB ‏655ms · resource load delay ‏**1425ms** · load duration ‏1050ms · render delay ‏51ms. أكبر حلقة هي التأخر في **اكتشاف** الصورة: لا تُطلب إلا بعد HTML ← JS (+حزم التطبيق الديناميكية) ← `GET /api/courses/bootcamps` ← رسم البطاقات. الواجهة SPA بتصدير ثابت وHTML المصدَّر يحوي «جاري تحميل إترا...» فقط.
- **على الجوال المحاكى** يتحدد الرقم بالبايتات التي تتنافس على ‎1.47Mbps قبل اكتمال الرسم: ~740KB صور + ~306KB خطوط + ~238KB JS. **LCP المرصود فعلياً (بلا محاكاة) في الحزام ≈ 2.05s**؛ الفارق مع 7.9s هو نموذج الشبكة البطيئة.
- **TTFB/Server wait (~0.5–0.9s):** حساب الصفحة في التطبيق 3–4ms (قيس على الخادم الحقيقي). التأخر شبكي: Cloudflare ← Bunny ← CranL (هولندا)، و`Cache-Control: no-cache` + `cf-cache-status: DYNAMIC` على HTML. لا تحسين مأمون في الكود هنا؛ التخزين على الحافة لـHTML يمسّ سياسة CSP (هاشات تتغيّر مع كل بناء) وحقن SEO، فلم أطبّقه.
- **unused JavaScript (910ms):** مكتبتا PostHog (~65KB) وSentry (~49KB) مضغوطتان داخل الحزمة الأولى والإنتاج بلا مفاتيح لهما.
- **CLS:** سبب 0.076 من 0.084 على سطح المكتب هو حاوية الهيرو.

## 4. ما نُفِّذ (ملفات)

| الملف | السبب |
|---|---|
| `apps/web/lib/analytics.ts`، `lib/observability.ts`، `components/AppErrorBoundary.tsx` | استيراد ديناميكي مشروط بالمفتاح؛ حاجز أخطاء بلا استيراد Sentry |
| `apps/web/lib/observability.spec.ts`، `analytics.spec.ts` | سلوك الترتيب/الابتلاع/عدم التحميل بلا مفتاح + حارس «لا استيراد ثابت» (يفشل على الشيفرة القديمة) |
| `apps/web/prototype/pages/editorial/HeroShowcase.tsx` | eager للغلافين وأولوية عالية للأول |
| `apps/web/prototype/pages/editorial/landing-editorial.css` | حجز مساحة حالة الشعار (CLS) |
| `apps/web/app/layout.tsx` | JetBrains Mono بلا preload |
| `apps/api/src/config/home-preload.ts` (+ spec) و`main.ts` | preload الغلافين في `/` |
| `apps/web/prototype/pages/editorial/homeCopy.spec.ts` | عقد يربط اختيار الخادم باختيار الواجهة |
| `apps/api/src/config/security-headers.ts` (+ spec) و`main.ts` | HSTS صريحة؛ قفل frame-src/worker-src |
| `apps/api/src/config/security-txt.ts` (+ spec) و`main.ts` | security.txt (RFC 9116) |
| `apps/api/src/config/cookie-options.ts` (+ spec) و`modules/auth/auth.controller.ts` | خيارات كوكي محروسة |
| `docs/operations/deploy.md`، `docs/releases/1.44.0.md` | توثيق التشغيل |

### جُرّب وأُهمل بالقياس (لا تُعِد المحاولة بلا قياس جديد)
- `preload: false` لخط ثمانية: LCP ‏8.41 ← 7.87 لكن **FCP تدهور** (1.83 ← 2.28s) والدرجة 74 ← 72.
- استيراد `App` استيراداً ثابتاً بدل `dynamic({ssr:false})` لإزالة قفزة الشبكة: **أسوأ** (LCP ‏8.93s، FCP ‏2.13s) — يضيف ~90KB JS و12 ملف CSS حاجباً للرسم.
- `fetchPriority="low"` لصور الكتالوج: بلا أثر قابل للقياس.
- preload لاستدعاء `/api/courses/bootcamps`: أقل من preload الصور بلا إضافة معتبرة معه.

## 5. نتائج الأمان

| البند | الحالة | التفاصيل |
|---|---|---|
| `csp_frames` | **Hardened (توثيق + قفل)** | كل مصدر في `frame-src` له وظيفة: `blob:` معاينة PDF للأدمن، StreamPay (4 قفزات)، Bunny، YouTube (نطاقان). لا `*` ولا `https:` ولا `data:`. `frame-ancestors 'none'`. السياسة لم تتغيّر؛ صار تغييرها يتطلب تعديل اختبار مقصود |
| `csp_workers` | **Hardened (توثيق + قفل)** — `blob:` مبرَّر | لا Workers في كود التطبيق. لكن `read-excel-file` ← `fflate.unzip` ينشئ Worker على blob لملفات xlsx > 512KB (استيراد جمهور Excel للأدمن)، وposthog-js يفعل ذلك لتسجيل الجلسات (معطّل). إسقاط `blob:` يكسر استيراداً إدارياً فلم أفعل |
| HSTS | **Hardened + Requires manual verification** | الأصل كان يرسل `includeSubDomains` والحافة تحذفه (إعداد Cloudflare). صار الأصل صريحاً وبلا `includeSubDomains`. تفعيله يتطلب قائمة النطاقات الفرعية الكاملة من Cloudflare (CT logs تُظهر `etra.sa` و`www` و`files` فقط، وDNS لم يُظهر نطاق بريد، لكن التخمين لا يكفي) |
| security.txt | **Confirmed (مفقود، يعود 404) — جاهز بانتظار قرارك** | الآلية جاهزة ومختبَرة؛ لا يُفعَّل قبل `SECURITY_CONTACT`. لا يوجد في المستودع بريد أمني معتمد ولا سياسة إفصاح |
| كوكيز المصادقة (7) | **Not a defect + Hardened** | `etra_rt`: `HttpOnly`، `Secure` في الإنتاج، `SameSite=Lax`، بلا `Domain`، `Path=/api/auth`، 7 أيام، تُدوَّر عند كل تجديد. رمز الوصول 15 دقيقة في الذاكرة لا كوكي. بلا بادئة `__Host-`/`__Secure-` عمداً (تُسقط كل الجلسات / `__Host-` تشترط `Path=/`). اختبارات e2e للمصادقة ناجحة |
| `Cache-Control` للبيانات الموثّقة | **Requires manual verification** | الكود يضبط `no-store` على كل `/api`، لكن Bunny يخفضها إلى `no-cache` على الحافة (موثّق سابقاً). `no-cache` يسمح بالتخزين مع إعادة التحقق في كاش مشترك؛ يُعالَج من لوحة Bunny |
| SPF | سليم | `v=spf1 include:spf.spacemail.com include:_spf.sndr.sh ~all` (`~all` softfail؛ التشديد إلى `-all` بعد التأكد من كل المرسلين) |
| DKIM | **Requires manual verification** | وُجد المحدِّد `sndr._domainkey`. محدِّد spacemail لم يُتحقق منه (غير معروف). لا يمكن تعداد المحدِّدات من الخارج |
| DMARC | سليم | `p=quarantine; pct=100; adkim=r; aspf=r; rua/ruf=dmarc@etra.sa`. تحقّق أن الصندوق `dmarc@etra.sa` موجود ويُقرأ |
| CAA | **Confirmed (لا سجلات)** | أي CA يستطيع الإصدار. توصية: إضافة CAA لمرجعيات Cloudflare. لم يُغيَّر DNS |

لم يُنفَّذ **HawkScan DAST**: لا مفتاح `HAWK_API_KEY` في البيئة.

## 6. مخاطر متبقية وتوصيات تحتاج موافقتك

1. **أحجام صور الأغلفة (أكبر رافعة متبقية للجوال).** تُخدَم 1672×941 (~190KB) وتُعرض بـ262–400px. Cloudflare Image Resizing **غير مفعّل** (`/cdn-cgi/image` ← 404). الحل: مشتقّات أصغر تُولَّد عند الرفع (sharp موجود في المشروع) + حقل في القاعدة + ترحيل للقائم، أو تفعيل Cloudflare Images. تقدير: يخفض بايتات LCP أكثر من النصف.
2. **تخزين `files.etra.sa`:** `cf-cache-status: DYNAMIC` ولا `Cache-Control` على الكائنات. أسماء الكائنات تحوي UUID فهي غير قابلة للتغيير فعلياً؛ يستحق Cache Rule في Cloudflare و`CacheControl: immutable` عند الرفع.
3. **شعار الترويسة:** `logo-email.png` ‏74KB (910×268) يُعرض بارتفاع 26–36px على كل صفحة. مشتقّ بحجم 3× يوفّر ~60KB، لكن `editorial-foundation.spec.ts` يفرض استعمال ملفَّي الشعار الرسميين: قرار علامة تجارية.
4. **الخطوط:** 5 أوزان Thmanyah ‏~306KB. تقليص (subsetting) يحتاج أدوات خطوط خارج المشروع.
5. **المعمارية:** HTML المصدَّر بلا محتوى (SPA عبر `BrowserRouter`). توليد الهيرو مسبقاً (prerender) هو الحل الجذري لـLCP/FCP لكنه إعادة هيكلة خارج النطاق.
6. **`cdn.etra.sa`** في قوائم `img-src`/`media-src` لا يُحلّ في DNS (NXDOMAIN) ولا يُستعمل إلا في بيانات الاختبار. إدراج مضيف ميّت في السياسة خطر استحواذ خامل. أوصي بحذفه بعد التأكد أن القاعدة لا تحوي روابط إليه.
7. **تفعيل PostHog/Sentry لاحقاً:** سيعمل بلا تراجع (تُحمَّل المكتبتان بعد الإقلاع). أخطاء تقع قبل تحميل Sentry (نافذة قصيرة) لن تُلتقط؛ كان الاستيراد الثابت يلتقطها. قرار يستحق مراجعتك عند تفعيل المراقبة.
8. **مفاتيح CranL/Cloudflare:** لم يُغيَّر أي إعداد خارجي.
