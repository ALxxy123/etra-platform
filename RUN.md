# تشغيل منصة إترا محلياً

## أول مرة فقط (إعداد)

افتح PowerShell في مجلد المشروع:

```powershell
cd C:\Users\Gamer\Desktop\etra-platform

# 1) ثبّت الحزم
pnpm install

# 2) ابنِ الحزم المشتركة (مطلوبة قبل تشغيل الـ API)
pnpm --filter "./packages/*" build

# 3) ولّد Prisma Client
pnpm --filter @etra/api db:generate
```

> انسخ `apps/api/.env.example` إلى `apps/api/.env` — وهو مضبوط على قاعدة محلية.
>
> ⛔ **لا توجّه التطوير المحلي إلى قاعدة الإنتاج.** كان هذا السطر يقول إن
> `.env` مهيّأ على «قاعدة CranL»، فبقي الرابط يشير إليها؛ ولمّا دُوّرت كلمة
> المرور صار كل مسار يقرأ القاعدة يردّ **«Internal server error»**، وشُخِّص
> خطأً على أنه عطل في الخادم الخارجي بينما الخادم سليم.

### قاعدة التطوير المحلية

```bash
docker compose up -d db      # المسار المقصود — بياناته تطابق .env.example
```

بلا Docker (على ويندوز مع PostgreSQL مثبَّتاً) — عنقود مستقلّ على منفذ غير
قياسي حتى لا يصطدم بأي خادم على 5432:

```bash
PGBIN="/c/Program Files/PostgreSQL/18/bin"
"$PGBIN/initdb.exe"  -D "$HOME/etra-dev-db" -U postgres -A trust -E UTF8
"$PGBIN/pg_ctl.exe"  -D "$HOME/etra-dev-db" -o "-p 55432" -l "$HOME/etra-dev-db/server.log" start
"$PGBIN/createdb.exe" -h localhost -p 55432 -U postgres etra_platform
```

ثم في `.env`: `DATABASE_URL="postgresql://postgres@localhost:55432/etra_platform"`
وطبّق المخطّط بـ`pnpm --filter @etra/api db:deploy`.
(العنقود لا يبدأ تلقائياً بعد إعادة التشغيل — أعِد أمر `pg_ctl … start` وحده.)

---

## التشغيل اليومي

### تشغيل كامل داخل Docker (محلي فقط)

```powershell
docker compose up --build
```

يفتح الواجهة على <http://localhost:3000> والـAPI على
<http://localhost:4000/api>. يبني صور التشغيل ثم يطبّق الهجرات وتهيئة القاعدة
قبل بدء الـAPI؛ الواجهة تقدّم ملفات التصدير الثابتة. قاعدة البيانات محفوظة في
المجلّد `db_data18`، والإيقاف بـ`docker compose down` يبقي البيانات.

هذا الملف للتطوير المحلي: `NODE_ENV=development` وبوابة الدفع `mock`، وجميع
المنافذ مربوطة بـ`127.0.0.1`. لا يحتاج مفاتيح دفع حقيقية ولا يفعّل البريد أو
تخزين R2. إنشاء الحسابات والبيانات التجريبية موضّح أدناه؛ لا تُزرع تلقائياً.
صورة الـAPI مستقلة عن الواجهة في هذا المسار؛ صورة الويب تقدّمها على المنفذ 3000.

صور التشغيل المبنية لا تتحدّث مع تعديل الملفات؛ أعد `docker compose up --build`
بعد التعديل، أو استخدم `pnpm dev` أدناه للتحديث المباشر. هذا ليس إعداد نشر إنتاجي.

### الطريقة الأسهل — أمر واحد (يشغّل الـ API + الواجهة معاً)

```powershell
cd C:\Users\Gamer\Desktop\etra-platform
pnpm dev
```

- الواجهة: http://localhost:3000
- الـ API: http://localhost:4000/api
- Swagger: http://localhost:4000/api/docs

للإيقاف: اضغط `Ctrl + C` في التيرمنل.

---

### الطريقة البديلة — تيرمنلان منفصلان (إخراج أوضح)

**تيرمنل 1 — الـ API:**
```powershell
cd C:\Users\Gamer\Desktop\etra-platform\apps\api
pnpm dev
```

**تيرمنل 2 — الواجهة:**
```powershell
cd C:\Users\Gamer\Desktop\etra-platform
pnpm --filter @etra/web dev
```

---

## البيانات والحسابات

القاعدة تبدأ فارغة. للبيانات التجريبية (مدير `admin@etra.test` / `Admin123!`
ومعسكران ومقال) شغّل البذرة: `pnpm --filter @etra/api exec prisma db seed`
(`SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD` يغيّران الحساب). أو أنشئ أول حساب من
صفحة التسجيل، أو أول مدير عبر:

```powershell
Invoke-RestMethod -Method Post http://localhost:4000/api/auth/bootstrap-admin `
  -ContentType "application/json" `
  -Body '{"fullName":"مدير إترا","email":"admin@example.com","password":"Admin12345"}'
```

في الإنتاج ضع `ADMIN_BOOTSTRAP_TOKEN` وأرسله داخل نفس الطلب كحقل `token`.

---

## ملاحظات

- **Redis** (اختياري): مطلوب فقط لطابور توليد الشهادات (BullMQ). بدونه كل شيء آخر يعمل.
- **الدفع**: افتراضياً يعمل `PAYMENT_GATEWAY=mock` كبوابة دفع وهمية. البوابة الفعّالة في الإنتاج **StreamPay**: `PAYMENT_GATEWAY=streampay` مع `STREAMPAY_API_KEY` و`STREAMPAY_API_SECRET` و`STREAMPAY_WEBHOOK_SECRET` (Moyasar غير نشطة).
- **الاختبارات**: `pnpm test` (وحدات؛ e2e تُتخطّى بلا قاعدة)، و`pnpm build:web && pnpm test:browser` لرحلات المتصفّح — التفاصيل في README.
- لو المنفذ مشغول، أوقف العملية القديمة:
  ```powershell
  Get-NetTCPConnection -LocalPort 4000 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
  Get-NetTCPConnection -LocalPort 3000 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
  ```
- أوامر قاعدة البيانات المفيدة:
  ```powershell
  pnpm --filter @etra/api db:studio    # واجهة Prisma Studio لتصفّح البيانات
  pnpm --filter @etra/api db:deploy    # تطبيق الـ migrations
  ```
