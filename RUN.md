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

> ملف `apps/api/.env` مهيّأ مسبقاً (رابط قاعدة CranL + أسرار التطوير).

---

## التشغيل اليومي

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

لا توجد حسابات أو بيانات تجريبية مضمّنة. أنشئ أول حساب من صفحة التسجيل،
أو أنشئ أول مدير عبر:

```powershell
Invoke-RestMethod -Method Post http://localhost:4000/api/auth/bootstrap-admin `
  -ContentType "application/json" `
  -Body '{"fullName":"مدير إترا","email":"admin@example.com","password":"Admin12345"}'
```

في الإنتاج ضع `ADMIN_BOOTSTRAP_TOKEN` وأرسله داخل نفس الطلب كحقل `token`.

---

## ملاحظات

- **Redis** (اختياري): مطلوب فقط لطابور توليد الشهادات (BullMQ). بدونه كل شيء آخر يعمل.
- **الدفع**: افتراضياً يعمل `PAYMENT_GATEWAY=mock` كبوابة دفع وهمية. عند الربط الحقيقي غيّرها إلى `moyasar` وضع `MOYASAR_SECRET_KEY`.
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
