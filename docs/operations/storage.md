# تخزين الملفات (Cloudflare R2)

المرشد يرفع مرفق الدرس **من متصفحه إلى R2 مباشرة** برابط موقّع يصدره الخادم.
البايتات لا تلمس الـAPI: ملف بحجم غيغابايت يمرّ عبر الخادم يستهلك ذاكرته
ونطاقه ويحجب عاملاً كاملاً طوال الرفع.

نتيجة هذا التصميم أن الرفع **طلب عابر للنطاقات**، فيلزم ضبط CORS على الحاوية
— وبدونه يفشل الرفع حتى لو كانت المفاتيح صحيحة تماماً.

## ما يُضبط مرة واحدة

### ١) الحاوية والمفاتيح

حاوية باسم `etra-files`، ومفتاح API بصلاحية `Object Read & Write` **مقصور
عليها** لا على الحساب كله. ثم في لوحة CranL على التطبيق:

| المتغيّر | من أين |
| --- | --- |
| `R2_ENDPOINT` | عنوان واجهة S3: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID` | من مفتاح الـAPI |
| `R2_SECRET_ACCESS_KEY` | من مفتاح الـAPI — **يُعرض مرة واحدة فقط** |
| `R2_BUCKET_NAME` | `etra-files` |
| `R2_PUBLIC_URL` | النطاق المخصّص: `https://files.etra.sa` |

> ⚠️ متغيّرات البيئة تُقرأ **عند الإقلاع**. تعديلها في CranL بلا إعادة تشغيل
> لا يصل العملية الحالية.

### ٢) الوصول العام — بدونه لا يفتح الطالب أي مرفق

`…r2.cloudflarestorage.com` هو **عنوان واجهة S3**: كل طلب عليه يحتاج توقيعاً،
فلا يصلح رابطاً عاماً. اربط نطاقاً مخصّصاً بالحاوية من `Settings ← Custom Domains`
— **`files.etra.sa`** في إترا — وضعه في `R2_PUBLIC_URL`.

نطاق `r2.dev` للاختبار فقط: محدود المعدّل وبلا كاش. النطاق المخصّص يمرّ عبر
شبكة Cloudflare ويستفيد من الكاش.

بلا ضبطه يقع الكود على عنوان الحساب، وكل رابط مرفق يعطي الطالب خطأ صلاحية.

### ٣) سياسة CORS

إعدادات الحاوية ← `CORS Policy`:

```json
[
  {
    "AllowedOrigins": ["https://etra.sa", "https://www.etra.sa"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

`Content-Type` مطلوب في `AllowedHeaders` تحديداً لأنه **جزء من التوقيع**:
الخادم يوقّع على نوع محتوى بعينه، ورفعٌ بنوع مختلف يُرفض — وهذا ما يمنع
تحويل رابط رفع صورة إلى رفع صفحة HTML قابلة للتنفيذ من نطاق ملفاتنا.

## التحقق بلا محتوى ولا واجهة

**أ) فحص CORS من الطرفية** (لا يحتاج مفاتيح — طلب الـpreflight غير موقّع):

```bash
curl -i -X OPTIONS \
  -H "Origin: https://etra.sa" \
  -H "Access-Control-Request-Method: PUT" \
  -H "Access-Control-Request-Headers: content-type" \
  "https://<ACCOUNT_ID>.r2.cloudflarestorage.com/etra-files/probe.txt"
```

المطلوب `200` مع ترويسة `access-control-allow-origin: https://etra.sa`.
أما `403` بلا ترويسات CORS فيعني أن السياسة غير سارية على هذه الحاوية.

**ب) المسار الإنتاجي كاملاً** — من متصفح مسجَّل دخوله بحساب أدمن/مرشد على
`etra.sa`، في `Console`:

```js
(async () => {
  const s = await (await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })).json();
  const r = await fetch('/api/storage/file/upload', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.data.accessToken },
    body: JSON.stringify({ fileName: 'r2-test.txt', contentType: 'text/plain' }),
  });
  const t = await r.json();
  console.log('التذكرة:', r.status, t);
  if (!r.ok) return;
  console.log('الرفع:', (await fetch(t.data.uploadUrl, {
    method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: 'etra r2 ok',
  })).status);
  console.log('القراءة العامة:', (await fetch(t.data.publicUrl)).status, t.data.publicUrl);
})();
```

المطلوب `201` ثم `200` ثم `200`. وتشخيص الفشل:

| يتوقّف عند | السبب |
| --- | --- |
| التذكرة، برسالة «غير مهيّأ» | المتغيّرات لم تصل العملية — أعد التشغيل |
| الرفع | سياسة CORS ناقصة أو لا تشمل `Content-Type` |
| القراءة العامة | النطاق المخصّص غير مربوط بالحاوية أو `R2_PUBLIC_URL` خطأ |

## حدود مقصودة في الكود

- **قائمة سماح لأنواع الملفات** في `storage.service.ts` — لا قائمة منع.
  `image/svg+xml` وحده ثغرة XSS مخزَّنة لو قُدِّم من نطاق ملفاتنا.
- **اسم الملف لا يُستعمل مفتاحاً**: قد يحوي `../` أو يصطدم بملف قائم فيدهسه.
  يبقى منه جزء عربي مقروء واللاحقة، والتفرّد من UUID.
- **صلاحية الرابط الموقّع ١٥ دقيقة**: تكفي لرفع ملف كبير على اتصال متواضع،
  ولا تُبقي رابطاً حيّاً بلا داعٍ.
