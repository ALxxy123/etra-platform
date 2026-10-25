# النشر

> ⚠️ **حقيقة مُتحقَّق منها (2026-10-25، سجل نشرات CranL):** تطبيقا CranL على `main` —
> الإنتاج `etra-platform-new` (`c7faf3fe`) والقديم `etra-platform` (`9bacc8b8`) — **ينشران
> تلقائياً عند كل push إلى `main`** (نشرات الدمج #50/#51/#53 أُنشئت في الثانية نفسها على
> التطبيقين). ما كان مكتوباً هنا عن «نشر يدوي» غير صحيح.
>
> **حتى 1.46.1:** الدمج في `main` = هجرة إنتاج (وظيفة `migrate` في CI) + نشر تلقائي لحاويتين
> كلتاهما تهاجر عند الإقلاع.
>
> **من 1.46.2 (على الفرع، غير مدموج):** الدمج لا يهاجر؛ الهجرة تشغيل يدوي لـ
> [`migrate-production.yml`](../../.github/workflows/migrate-production.yml) بموافقة، والإقلاع
> يتحقق فقط (`MIGRATIONS_ON_START=verify`) ويرفض العمل على مخطط ناقص. يبقى النشر التلقائي من
> CranL قائماً حتى يُعطَّل من لوحته — قرار منفصل. التفاصيل:
> [`wallet-release-safety.md`](./wallet-release-safety.md).

## ما يجب ضبطه مرّة واحدة

`Settings → Secrets and variables → Actions`:

| السرّ | القيمة |
| --- | --- |
| `CRANL_API_TOKEN` | مفتاح CranL بصلاحية النشر على مشروع ETRA |
| `CRANL_APP_ID` | `c7faf3fe-59fc-475f-a15d-ee34c576827a` |

ومتغيّر اختياري `HEALTH_URL` إن تغيّر النطاق (الافتراضي `https://etra.sa/api/health`).

بلا هذين السرّين تُتخطّى الوظيفة بسطر في السجل ولا تُحوّل كل دفعة إلى بناء
أحمر.

## لماذا لا يكفي انتظار نجاح البناء

**`status: "succeeded"` من CranL يعني انتهاء البناء، لا أن النطاق صار يخدم النسخة
الجديدة.** رُصد تأخّر دقيقتين والنطاق ما زال على الحاوية القديمة — أي أن
اعتماد حالة البناء وحدها يجعل النشر يبدو ناجحاً وهو لم يصل المستخدم بعد.

يستخدم السكربت واجهة CranL الحالية: `deploy_app` و`list_deployments` مع
`app_id`. ويتجاهل سجل النشر السابق حتى يظهر نشر جديد، ثم يطابق ختم الكوميت
في `/api/health` مع `EXPECT_COMMIT` أو كوميت النشر إن أتاحته الاستضافة، مع
شرط `db=up`.

إذا لم تُظهر الاستضافة ختم الكوميت، يلزم تعيين `EXPECT_VERSION` صراحةً.
لا يقبل البديل إلا إصداراً مختلفاً عن الإصدار الذي كان يعمل قبل النشر،
و`builtAt` أحدث من وقت البناء السابق. يظهر تحذير بأن هذا يثبت وصول الإصدار
ولا يثبت هوية الكوميت. انخفاض `uptime` وحده لا يُعد نجاحاً. إعادة نشر الإصدار
نفسه تحتاج ختم كوميت يمكن التحقق منه، وإلا يفشل الفحص تحفظياً.

يفشل النشر صراحةً إذا فشل البناء، أو انتهت المهلة، أو اكتمل البناء ولم يتحوّل
الترافيك خلال ٥ دقائق.

## نشر يدوي من جهازك

```bash
export CRANL_API_TOKEN='…'
export CRANL_APP_ID='c7faf3fe-59fc-475f-a15d-ee34c576827a'

DRY_RUN=1 node scripts/cranl-deploy.mjs   # يفحص الاتصال والصلاحية بلا نشر
EXPECT_VERSION='<الإصدار الجديد>' node scripts/cranl-deploy.mjs # نشر فعلي
```

> 💡 **هذا المسار يتجاوز عطلاً معروفاً:** خادم `cranl-api` عبر MCP يرتدّ أحياناً
> لحساب قديم فيرد `404 Application not found`. الاستدعاء المباشر هنا يستخدم
> المفتاح الذي تمرّره أنت، فلا يتأثّر بذلك الارتداد.

## متغيّرات البيئة تُضبط في CranL لا هنا

CranL يبني المستودع بنفسه (Railpack)، فمتغيّرات البناء — ومنها
`NEXT_PUBLIC_SENTRY_DSN` و`NEXT_PUBLIC_POSTHOG_KEY` التي تُحقن وقت بناء
الواجهة — تُضبط في لوحة CranL على التطبيق، لا في أسرار GitHub.

### أصول CORS

`WEB_ORIGIN` **قيمة واحدة** — تُبنى منها روابط البريد والشهادات وإعادة التوجيه
بعد الدفع. لإضافة أصل مسموح به في CORS (نطاق `www` مثلاً) استخدم
`EXTRA_CORS_ORIGINS` بقائمة مفصولة بفواصل؛ لا تُستعمل في بناء أي رابط.

### نطاقات CSP

السياسة صارمة: `img-src` و`connect-src` و`frame-src` لا تقبل `https:` المفتوح،
والنطاقات المعروفة مُدرجة في الكود ومشتقّة من `R2_PUBLIC_URL` و`WEB_ORIGIN`
و`SENTRY_DSN`. إن أضفت محتوى يشير إلى نطاق جديد (صورة مقال على مضيف خارجي
مثلاً) **لن تُعرض** حتى يُدرج نطاقها. أضفه في لوحة CranL بلا نشر جديد:

| المتغيّر | متى |
|---|---|
| `CSP_IMG_HOSTS` | نطاق صور أو ملفات وسائط جديد |
| `CSP_CONNECT_HOSTS` | خدمة يتصل بها المتصفّح مباشرة (تحليلات، مراقبة) |
| `CSP_FRAME_HOSTS` | مشغّل فيديو أو بوابة دفع تُؤطَّر داخل الصفحة |

القيمة قائمة مفصولة بفواصل أو مسافات: `"https://a.example https://b.example"`.

⚠️ قائمتا `frame-src` و`worker-src` **مبرَّرتان نطاقاً نطاقاً** ومقفلتان باختبار
(`security-headers.spec.ts`): `blob:` في `frame-src` لمعاينة PDF للشهادة عند
الأدمن، و`blob:` في `worker-src` لأن `read-excel-file` يفكّ ملفات xlsx الأكبر من
512KB بـWorker على blob (استيراد جمهور Excel). حذف أيّهما يكسر وظيفة إدارية.

### HSTS — `includeSubDomains` و`preload` قراران صريحان

الأصل كان يرسل `max-age=31536000; includeSubDomains` (افتراضي helmet) بينما
Cloudflare تستبدلها على الحافة بـ`max-age=15552000` وحدها. صار الأصل يرسل
`max-age=31536000` **بلا** `includeSubDomains` افتراضياً، أي مطابقاً لما يراه
المتصفّح اليوم، فإزالة إعداد Cloudflare يوماً لا تفاجئ أي نطاق فرعي.

| المتغيّر | القيمة | ملاحظة |
|---|---|---|
| `HSTS_MAX_AGE` | ثوانٍ (افتراضي `31536000`، الحد ٢٤ شهراً) | قيمة غير صالحة ⇒ الافتراضي |
| `HSTS_INCLUDE_SUBDOMAINS` | `true` | **لا تفعّله** قبل التحقق أن كل نطاق فرعي (مرئي في لوحة DNS في Cloudflare، لا الموقع فقط) يخدم HTTPS صالحاً: أي نطاق فرعي لا يفعل سيتعذّر وصوله عند كل زائر سبق له زيارة etra.sa طوال المدّة |
| `HSTS_PRELOAD` | `true` | يُرسَل فقط مع `includeSubDomains` و`max-age` ≥ سنة. التزام شبه نهائي: الخروج من قائمة المتصفّحات يستغرق شهوراً. لا تفعّله قبل التقديم المقصود في hstspreload.org |

ولا يظهر الأثر على etra.sa ما دام إعداد HSTS في Cloudflare (SSL/TLS ← Edge
Certificates) يستبدل الترويسة: غيّره هناك أيضاً.

### `/.well-known/security.txt` (RFC 9116)

لا يُقدَّم الملف (يعود 404) إلا بعد ضبط جهة اتصال أمنية يملكها المسؤول —
لا يوجد بريد افتراضي عمداً، فقناة إفصاح لا يقرؤها أحد أسوأ من غيابها.

| المتغيّر | |
|---|---|
| `SECURITY_CONTACT` | **مطلوب**. بريد أو `mailto:` أو `https://` أو `tel:+…`، ويجوز أكثر من واحد بفواصل (الأول مفضَّل) |
| `SECURITY_TXT_EXPIRES` | اختياري، ISO 8601 خلال سنة؛ بدونه يُحسب تلقائياً (٦ أشهر) |
| `SECURITY_POLICY_URL` | اختياري، رابط سياسة إفصاح منشورة (`https`) |
| `SECURITY_PREFERRED_LANGUAGES` | اختياري، مثل `ar, en` |

`Canonical` يُشتقّ من `WEB_ORIGIN`. ولأن Cloudflare وBunny أمام الخادم، امسح
الكاش بعد أول ضبط إن كان 404 مخزَّناً.

### كوكي التجديد

`COOKIE_SAMESITE` ∈ `lax` (افتراضي) | `strict` | `none` بأي حالة أحرف؛ القيمة
الخارجة عن المجموعة تُعامَل `lax`، و`none` تفرض `Secure`. الخصائص كلها
(`HttpOnly`، `Secure` في الإنتاج، بلا `Domain`، `Path=/api/auth`، ٧ أيام)
محروسة بـ`cookie-options.spec.ts`.

## خطوة يدوية في Bunny CDN — ترويسة CORS على الأصول

⚠️ **لا تُنفَّذ من المستودع.** أمام `etra.sa` منطقة سحب Bunny
(pull zone `6203786`) ثم Cloudflare. المنطقة تحقن على الأصول الثابتة:

```
access-control-allow-origin: *
access-control-allow-headers: …
access-control-expose-headers: …
```

وهذا مصدر تنبيه **Cross-Domain Misconfiguration** في OWASP ZAP على
`/_next/static/*` — لا الخادم. الخادم لا يضيف CORS لأي أصل ثابت إطلاقاً.

الجانب الخطر من التنبيه (اقتران `*` مع `Access-Control-Allow-Credentials: true`)
عولج في الكود: الخادم لم يعد يرسل `Allow-Credentials` إلا لأصل مصرَّح به فعلاً.
لإغلاق التنبيه كلياً:

1. افتح لوحة Bunny ← Pull Zone `6203786` ← **Headers**.
2. أطفئ **Add CORS header** (أو احصرها بنطاقات إترا وحدها).
3. امسح الكاش، ثم تحقّق:
   ```bash
   curl -sI -H "Origin: https://evil-example.com" https://etra.sa/_next/static/chunks/<ملف>.js \
     | grep -i access-control
   ```
   المخرَج المطلوب: لا شيء.

`*` على أصل ثابت عام لا يسرّب بيانات بذاته (لا كوكيز ولا جلسة)، لكن إبقاءه
يترك التنبيه قائماً في كل فحص لاحق.

ملاحظة: `/cdn-cgi/*` (مثل `/cdn-cgi/trace`) يرسل `*` من Cloudflare نفسها ولا
يُتحكَّم فيه — تنبيه ZAP عليه يُعلَّم False Positive.

## الكاش مزدوج: امسح Bunny **و**Cloudflare

`cranl_purge_cache` يمسح Bunny وحدها؛ Cloudflare أمامها تحتفظ بنسختها. في
2026-09-16 بقيت `/favicon.ico` و`/apple-touch-icon.png` على Cloudflare منذ
2026-08-31 بنوع `text/html` وبسياسة CSP قديمة (`'unsafe-inline'` و`https:`) —
وهي مصدر تنبيهات ZAP الثلاثة على CSP. تحقّق بعد أي مسح:

```bash
curl -sI https://etra.sa/favicon.ico | grep -iE "content-type|cf-cache|unsafe-inline"
```

المطلوب: `image/vnd.microsoft.icon` بلا `unsafe-inline`. وإلا: Cloudflare ←
Caching ← Configuration ← **Custom Purge** بالرابطين (أو Purge Everything).

منذ v1.15.1 يعيد الخادم **404** لأي أصل مفقود (`spa-fallback.ts`) بدل قشرة
HTML، فلا يتكرّر تخزين صفحة تحت اسم ملف.

## ضبط أمني بعد النشر (v1.16.x)

كل البنود التالية **اختيارية ولا تغيّر السلوك حتى تُضبط** — لكن بقاءها فارغة
خطرٌ موثَّق في تدقيق 2026-09-16.

### `TRUST_PROXY` — عنوان العميل الحقيقي لحدّ المعدّل

بلا الإعداد يكون `req.ip` عنوان آخر وسيط، فيتقاسم كل الزوّار عدّاد حدّ الدخول
نفسه. لا تخمّن السلسلة — اقرأها:

1. ادخل `https://etra.sa` بحساب أدمن، وفي وحدة تحكّم المتصفح:
   ```js
   fetch('/api/health/proxy-chain', {
     headers: { Authorization: 'Bearer ' + sessionStorage.getItem('etra-access-token') },
   }).then((r) => r.json()).then(console.log)
   ```
   (اسم المفتاح في `prototype/lib/cartStorage.ts` — `ACCESS_TOKEN_KEY`.)
2. `forwardedFor` يبدأ بعنوانك ثم الوسطاء. `TRUST_PROXY` = عدد **الوسطاء
   الموثوقين** بعد عنوانك (عادةً `forwardedHops`)، أو قائمة شبكاتهم.
3. `true` مرفوض عمداً. وتنبّه: `etra-platform-rqtyre.cranl.net` يصل الخادم دون
   Cloudflare بقفزات أقل — عددٌ محسوبٌ على مسار `etra.sa` قد يصدّق على المسار
   المباشر عنواناً يكتبه المهاجم. الأسلم قائمة شبكات الوسطاء لا العدد.

### `DATABASE_CA_CERT` — التحقق من شهادة القاعدة

`sslmode=no-verify` يشفّر ولا يتحقق من الخادم. اطلب شهادة CA من مزوّد القاعدة
(CranL) وضعها في المتغيّر (PEM، أو base64 منه). عندها يُحذف `sslmode` من
الرابط تلقائياً ويُفرض التحقق (`database/database-tls.ts`). وقيّد منفذ القاعدة
بجدار ناري على عناوين CranL إن أمكن.

### `BUNNY_STREAM_TOKEN_KEY` — روابط الفيديو الموقّعة

بلا المفتاح تُسلَّم روابط تضمين دائمة يمكن مشاركتها. فعّل **Token
Authentication** من لوحة Bunny Stream وضع المفتاح. تقرير الإقلاع يقول
«روابط تشغيل موقّعة» حين يعمل.

### إثباتات الطلاب القديمة في الحاوية العامة

منذ v1.16.x تُحفظ الوثائق خاصّة في القاعدة. الطلبات السابقة ما زالت روابطها
تحت `student-proofs/` في `files.etra.sa`. بعد البتّ فيها احذف البادئة من R2
(لوحة Cloudflare ← R2 ← `etra-files` ← `student-proofs/`).

## تقسيط تابي (v1.16.0)

تابي **مطفأ** ما لم يُضبط `TABBY_ENABLED=true`. الوضع التجريبي على الإنتاج
محصور في حسابات فحص تابي (`TABBY_QA_EMAILS`) فلا يُكمل طالبٌ دفعة تجريبية
يظنّها حقيقية. الإعداد يُرفض عند الإقلاع إن نقص مفتاح، أو خالف `TABBY_MODE`
بادئة المفاتيح، أو كانت القائمة فارغة/`*` في الوضع التجريبي.

| المتغيّر | فحص تابي (sandbox) | بعد مفاتيح الإنتاج (live) |
|---|---|---|
| `TABBY_ENABLED` | `true` | `true` |
| `TABBY_MODE` | `sandbox` | `live` |
| `TABBY_PUBLIC_KEY` / `TABBY_SECRET_KEY` | `pk_test_…` / `sk_test_…` | `pk_…` / `sk_…` (بلا `_test_`) |
| `TABBY_WEBHOOK_SECRET` | قيمة عشوائية قوية (`openssl rand -hex 32`) | قيمة جديدة |
| `TABBY_QA_EMAILS` | بريد حسابات الفحص على etra.sa (فواصل) | تُفرَّغ |

تسجيل الـwebhook (خدمة ذاتية عند تابي) — بالمتغيّرات نفسها في بيئتك المحلية:

```bash
TABBY_SECRET_KEY='…' TABBY_WEBHOOK_SECRET='…' node scripts/tabby-webhook.mjs register https://etra.sa/api/payments/webhooks/tabby
TABBY_SECRET_KEY='…' node scripts/tabby-webhook.mjs list
```

⚠️ **يُسجَّل لكل مفتاح:** ما سُجّل بمفتاح `sk_test_` لا يستقبل دفعات الإنتاج —
أعد التسجيل بمفتاح الإنتاج عند التحويل. و`TABBY_WEBHOOK_SECRET` على CranL
يجب أن يطابق القيمة المسجَّلة حرفياً، وإلا رُفض كل إشعار بـ401 (تبقى المزامنة
عند العودة والمهمة الدورية كل دقيقتين، لكن لا تعتمد عليهما وحدهما).
