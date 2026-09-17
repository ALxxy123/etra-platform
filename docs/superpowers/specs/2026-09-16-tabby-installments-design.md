# تقسيط تابي (Tabby Pay-in-4) — التصميم

**التاريخ:** 2026-09-16 · **الإصدار المستهدف:** v1.16.0 · **الحالة:** معتمد من المالك

## الهدف

إتاحة «ادفع لاحقًا مع تابي» لشراء المعسكرات والدورات على **الموقع** (لا تطبيقات)،
بجانب البطاقة عبر StreamPay، بما يجتاز قائمة اعتماد تابي
([Full Testing Checklist](https://docs.tabby.ai/pay-in-4-custom-integration/full-testing-checklist))
ليصدر مفاتيح الإنتاج.

**خارج النطاق:** الاشتراكات (بيعها موقوف، وتابي لا يصلح لدفع متكرر)، تطبيقات الجوال،
النزاعات (Disputes)، تعدد الدول.

## القرارات المحسومة

| القرار | الاختيار |
|---|---|
| النطاق | كامل حسب قائمة تابي: خيار الدفع + الفحص المسبق + الإعلانات في صفحة المعسكر والسلة + الاسترداد |
| الجوال | يُطلب عند اختيار تابي إن لم يكن في الحساب، ويُحفظ في الحساب |
| المنطقة | KSA: `https://api.tabby.sa` (مُتحقَّق حيّاً بمفاتيح الاختبار) |
| اللغة | `ar` (الموقع عربي فقط) |
| السعر | مطابق للبطاقة حرفياً — من `checkout-pricing.ts` وحده |
| التسوية | مسار واحد: `PaymentsService.settlePaymentLocked` — لا نسخة لتابي |

## المعمار

### تعدّد البوابات

اليوم: `PAYMENT_PROVIDER` بوابة واحدة للموقع. يبقى كما هو ويُسمّى «البوابة الأساسية»،
ويُضاف `PaymentGatewayRegistry` يحلّ البوابة **بحسب الدفعة**:

- الإنشاء: `method: 'card' | 'tabby'` في طلب الشراء (الافتراضي `card`).
- الاسترداد والمزامنة والـwebhook: بوابة `payment.provider` لا الأساسية.
  (يُصلح عيباً كامناً: `refundByAdmin` كان ينادي الأساسية أياً كانت بوابة الدفعة.)
- تابي **اختياري**: بلا `TABBY_SECRET_KEY` و`TABBY_PUBLIC_KEY` يختفي من الموقع كلياً.

### عقد البوابة (`IPaymentProvider`) — إضافات اختيارية

- `VerifiedWebhook.status` يُضاف له `'authorized'`: مالٌ محجوز لم يُؤكَّد بعد.
- `capture?(params)`: تأكيد التحصيل بمفتاح تكرار ثابت.
- `fetchPayment?(providerPaymentId)`: قراءة الحالة من البوابة (مصدر الحقيقة) — للمزامنة والمهمة المجدولة.
- `CreatePaymentParams.buyer?`: بيانات المشتري وتاريخه (تابي يشترطها؛ StreamPay يتجاهلها).
- خطأ نوعي `GatewayDeclinedError(reason)`: رفضٌ تجاري لا عطل.

### `TabbyProvider`

| الدالة | السلوك |
|---|---|
| `createPayment` | `POST /api/v2/checkout` بالحمولة الكاملة. `status !== created` أو غياب `web_url` ⇒ `GatewayDeclinedError`. يعيد `payment.id` و`web_url`. جلسة جديدة لكل ضغطة. |
| `prescore` | الحمولة المختصرة (مبلغ + مشترٍ). خطأ شبكة/مهلة ⇒ «متاح» (fail-safe كما توصي تابي). |
| `verifyWebhook` | يقارن الترويسة السرّية (`timingSafeEqual`)، **ثم لا يثق بالجسم**: يقرأ الدفعة بـ`GET /api/v2/payments/{id}`. |
| `fetchPayment` | `AUTHORIZED` ⇒ `authorized` · `CLOSED` بتحصيل ⇒ `paid` · `CLOSED` باسترداد كامل ⇒ `refunded` · `CLOSED` بلا تحصيل، `REJECTED`، `EXPIRED` ⇒ `failed` · `CREATED` ⇒ `pending`. المصفوفات تُجمع لا تُقرأ بالموضع. |
| `capture` | `POST /api/v2/payments/{id}/captures` بالمبلغ كاملاً و`reference_id = capture-{etraPaymentId}`. |
| `refund` | `POST /api/v2/payments/{id}/refunds` بـ`reference_id = refund-{etraPaymentId}` (استرداد كامل واحد). |

**حمولة الجلسة:**
- `order.reference_id` = `meta.order_id` = معرّف دفعة إترا · `meta.customer` = معرّف المستخدم.
- بند واحد: عنوان المعسكر، `unit_price` = سعر القائمة، `category: "Education"`، `product_url`.
- `order.discount_amount` = خصم الطالب + الكوبون ⇒ `amount = unit_price − discount` (ثابتة تابي، ومحقَّقة في `checkout-pricing`).
- `buyer_history`: `registered_since` = `user.createdAt`، `loyalty_level` = عدد دفعاته المدفوعة، `is_email_verified`، `is_social_networks_connected` = حساب قوقل.
- `order_history`: آخر ١٠ دفعات (عدا الحالية) بحالاتها الحقيقية؛ `payment_method` يُحذف لما ليس بطاقة.
- `attachment.payment_history_simple`: بيانات حقيقية فقط (دفع سابقاً؟ أول/آخر دفعة).
- `shipping_address`: ⚠️ منتج رقمي بلا عنوان — يُرسل ثابت واحد صريح «توصيل رقمي — etra.sa»
  في `DIGITAL_DELIVERY_ADDRESS`، لا عنوان مختلق للطالب. **سؤال مفتوح لتابي** (البيئة التجريبية تقبل الحذف).

### التدفّق

```
الطالب يفتح الدفع ─► POST /payments/tabby/eligibility ─► متاح؟ يُعرض تابي : رسالة الرفض الرسمية
الطالب يضغط «إكمال الطلب» (تابي) ─► POST /payments/course {method:'tabby', phone?}
   ─► Payment(PENDING, provider=TABBY) ─► جلسة تابي ─► تحويل الصفحة إلى web_url
تابي يعيد الطالب ─► /payment/callback?paymentId=…  ─► POST /payments/mine/:id/sync
                                   webhook ─► POST /payments/webhooks/tabby
                          كل دقيقتين ─► مهمة مزامنة الدفعات المعلّقة
الثلاثة ─► PaymentsService.reconcileFromGateway (تحت paymentLock)
   authorized ─► تطابق المبلغ ─► capture ─► settle(PAID)
   paid ─► settle(PAID) · failed ─► FAILED · refunded ─► سحب الوصول
```

**قواعد تابي المطبَّقة:**
- الحالات للأمام فقط: `PAID` لا يعود `PENDING`، و`CLOSED` المتأخر يُعامل كنجاح.
- التحصيل لا يُطلق إن وُجد تحصيل سابق (`captures[]` غير فارغة ⇒ الحالة عندنا من `fetchPayment`).
- مهلة التحصيل ليست فشلاً: يُرمى الخطأ فتعيد تابي الإرسال، والمهمة المجدولة تعيد المحاولة بالمفتاح نفسه.
- webhook لدفعة لا نعرفها ⇒ **404** (تعيد تابي المحاولة) — بخلاف StreamPay.
- الرفض عند إنشاء الجلسة ⇒ ٤٢٢ برسالة تابي المعتمدة، والدفعة `FAILED`، ويُسجَّل `info` لا `error`.

### الواجهات الخلفية الجديدة

| المسار | الحماية | الغرض |
|---|---|---|
| `GET /payments/methods` | عام | `{ tabby: { enabled, publicKey, merchantCode } }` — المفتاح العام وحده |
| `POST /payments/tabby/eligibility` | مستخدم، ١٠/دقيقة | الفحص المسبق للمبلغ المحسوب على الخادم |
| `POST /payments/course` | مستخدم | يُضاف `method` و`phone` |
| `POST /payments/mine/:id/sync` | مالك الدفعة، ٢٠/دقيقة | مزامنة الحالة عند العودة |
| `POST /payments/webhooks/tabby` | ترويسة سرّية | إشعارات تابي |

### الواجهة

#### لماذا إعلانات مخصّصة لا سكربت تابي (مُتحقَّق في متصفح 2026-09-16)

`tabby-promo.js` و`tabby-card.js` يحقنان عناصر `<style>` داخل shadow root. تحت
سياسة إترا (`style-src 'self'` + هاشات، بلا `'unsafe-inline'`) رُفضت **٣٨ كتلة
نمط** وخرجت البطاقة بطول ١٥٢٩px بلا تنسيق. تشغيلهما يستلزم `'unsafe-inline'`
على الموقع كله — تراجع عن تشديد 2026-08-31 يرصده ZAP. وعزلهما في صفحة مستقلة
داخل iframe لا يصلح: نافذة «لمعرفة المزيد» طبقة داخل الصفحة نفسها فتُقصّ بحدود
الإطار.

فنستعمل البديل الذي توثّقه تابي لهذه الحالة بالذات
([Custom Promo Snippets](https://docs.tabby.ai/pay-in-4-custom-integration/on-site-messaging#custom-promo-snippets)):
- **النص المعتمد:** «4 دفعات بقيمة XX.XX شهريًا أو حتى 12 شهرًا. اعرف المزيد»،
  و`XX.XX = الإجمالي × 1.015 ÷ 4` (معادلة تابي).
- **الشعار:** شارة تابي الرسمية (SVG مستخرج من سكربتهم) في `public/brand/tabby-badge.svg`.
- **«اعرف المزيد»:** نافذة (Modal) بإطار صفحة تابي المستضافة
  `https://checkout.tabby.sa/promos/product-page/installments/ar/?price=…&currency=SAR&merchant_code=…&public_key=…`
  (لا ترسل `X-Frame-Options` — مُتحقَّق).
- ⚠️ تابي تطلب **إبلاغ مديرها** باستعمال الإعلان المخصّص.

#### العناصر

- **`TabbyPromo`** (مكوّننا) تحت السعر في صفحة المعسكر وفي ملخص السلة — لكل المبالغ بلا حد، ويتحدّث مع المبلغ.
- **خيار الدفع:** «ادفع لاحقًا مع تابي» + الشارة + النص المعتمد تحته، في السلة وفي خطّ الشراء بصفحة المعسكر.
- **حقل الجوال** يظهر عند اختيار تابي لمن ليس في حسابه جوال صالح.
- **فحص الأهلية** عند فتح الدفع وعند تغيّر المبلغ؛ الرفض يعطّل الخيار ويعرض الرسالة المعتمدة.
- **التحويل** في النافذة نفسها (`window.location.assign`).
- **صفحة النتيجة:** رسائل تابي المعتمدة للإلغاء والرفض، وتفريغ السلة عند النجاح فقط.
- **CSP:** إضافة واحدة — `https://checkout.tabby.sa` في `frame-src` (نافذة «اعرف المزيد»)، مثبَّتة في `security-headers.ts` ومحروسة باختبار. لا سكربت خارجي ولا `'unsafe-inline'`. التحويل إلى صفحة الدفع تنقّل كامل لا يمسّه CSP.

### الإعدادات

| المتغيّر | الوصف |
|---|---|
| `TABBY_SECRET_KEY` | `sk_…` — الخادم فقط |
| `TABBY_PUBLIC_KEY` | `pk_…` — يُسلَّم للواجهة |
| `TABBY_MERCHANT_CODE` | `ETRA` |
| `TABBY_WEBHOOK_SECRET` | قيمة عشوائية تُسجَّل مع الـwebhook |
| `TABBY_API_BASE` | افتراضي `https://api.tabby.sa` |

في الإنتاج: إن ضُبط أحد مفتاحَي تابي وجب ضبط الأربعة (وإلا يرفض الإقلاع).

### قاعدة البيانات

هجرة واحدة: `ALTER TYPE "PaymentProvider" ADD VALUE 'TABBY'`. معرّف دفعة تابي في العمود العام `moyasarPaymentId`.

## الاختبار

- **وحدات:** `TabbyProvider` (الحمولة وثابتة المبلغ، الترويسة، خريطة الحالات، التحصيل، الاسترداد، الرفض، fail-safe)، و`PaymentsService` (authorized⇒capture⇒PAID، عدم تطابق المبلغ يمنع التحصيل، 404 للمجهول، الحالات للأمام، فشل التحصيل لا يمنح وصولاً، اختيار البوابة بالدفعة)، و`security-headers`، و`env.validation`.
- **Playwright:** خيار تابي وحقل الجوال ورسالة الرفض والتحويل، بلقطات 390/768/1440.
- **Sandbox حيّ:** نجاح، رفض مسبق، رفض في صفحة تابي، إلغاء، وإغلاق التبويب بعد OTP — ببيانات تابي التجريبية.

## التشغيل والإطلاق

1. ضبط المتغيّرات بمفاتيح الاختبار على CranL، ثم النشر.
2. تسجيل الـwebhook بـ`scripts/tabby-webhook.mjs` (بموافقة المالك — نداء خارجي).
3. تشغيل السيناريوهات الخمسة، ثم إبلاغ تابي (Zia) لبدء QA.
4. بعد الاعتماد: مفاتيح الإنتاج ⇒ **إعادة تسجيل الـwebhook** بمفتاح الإنتاج.

## أسئلة مفتوحة لتابي

1. `shipping_address` لمنتج رقمي: هل يُحذف أم يُقبل عنوان «توصيل رقمي»؟
2. `attachment.education_details`: حقولها الإلزامية (`payment_tenure_months`، سجل التأخّر) لا نملكها بصدق — هل هي مطلوبة؟
3. اعتماد الإعلان المخصّص بدل السكربت (سبب CSP أعلاه).
