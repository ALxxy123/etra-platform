# تحديث سياسة أوامر Cisco 1.93.1

> القيم بين `< >` تُستبدل من سجل التشغيل الخاص، ولا تُكتب في Git: `<lab-host>` خادم اللابات، و`<lab-admin>` حساب الإدارة عليه ومفتاحه `<lab-admin-key>`. المثبّتات تتطلب صلاحية root؛ إن لم يكن الحساب root فشغّل الأوامر البعيدة عبر `sudo`. لا تستخدم مفتاح الربط المقيّد الخاص بالمنصة لهذه الأوامر.

هذا إجراء الحزمة السابقة. بعد تثبيت كتالوج 1.94.0 استخدم إجراء
CISCO_BOOTCAMP_DEPLOYMENT.md؛ لا تستبدل المشغّل الأحدث بملفات 1.93.1.

التعديل مجهّز محليًا ولم يُطبّق على VPS أو CranL ضمن تجهيز هذه الحزمة.
أغلق محاولات الطلاب والمعاينات من المنصة قبل التثبيت؛ المشغّل سيُعاد تشغيله.

من Windows PowerShell:

```powershell
scp -i "<lab-admin-key>" "<local-release-folder>\iol-command-policy-1.93.1.tar" <lab-admin>@<lab-host>:/srv/cranl/iol/
```

بعد نجاح النقل:

```powershell
ssh -i "<lab-admin-key>" <lab-admin>@<lab-host> "install -d -m 700 /srv/cranl/iol/releases/command-policy-1.93.1 && tar -xf /srv/cranl/iol/iol-command-policy-1.93.1.tar -C /srv/cranl/iol/releases/command-policy-1.93.1 && python3 /srv/cranl/iol/releases/command-policy-1.93.1/scripts/network-live/install_command_policy.py"
```

المثبت ينسخ ملفات المشغّل الثلاثة بعد حفظ السابق، ويلغي الكاش، ويعيد تشغيل
الخدمة. يبقي ملفات المفاتيح وiourc والصور والكتالوج دون تعديل. يحاول استعادة
الكود السابق إذا فشل التثبيت أو بدء الخدمة. لا يشغّل هجرات قاعدة بيانات.
إذا ظهرت رسالة خطأ فتوقف، ولا تكرر التثبيت أو تحذف أي لاب يدويًا.

بعد ظهور PASS:

```powershell
ssh -i "<lab-admin-key>" <lab-admin>@<lab-host> "python3 /srv/cranl/iol/pilot-code/verify_real.py 1.1.0 --http"
```

المطلوب نجاح CLI والتصحيح وإعادة الضبط والتنظيف. --http مهم لأنه يمر عبر
الخدمة العاملة لتنسيق تخصيص العناوين والموارد بدل تشغيل مخصّص ثانٍ مستقل.
هذا الفحص يشغّل أجهزة حقيقية على VPS ولم يُنفذ في اختبارات Windows المحلية.

ثم من معاينة المنصة تحقق أن show version وsh ver مرفوضان، وأن show
running-config لا يعرض سطر version مع بقاء إعدادات المنافذ ظاهرة. نشر طبقة
المنصة 1.93.1 يتطلب دمج فرع codex/network-command-policy-1-93-1 في main
بالإجراء المعتاد ثم النشر على CranL. حظر المشغّل نفسه فعال قبل دمج المنصة.

تغيير الكتالوج القديم غير مطلوب؛ الحظر العالمي يسري حتى لو ذكره إصدار قديم
ضمن قائمة الأوامر. فحص الجاهزية الإداري داخل المشغّل ما زال يستخدم show
version داخليًا ولا يعرض نتيجته للطالب.
