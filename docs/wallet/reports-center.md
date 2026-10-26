# مركز تقارير المحفظة — تصميم معماري (لم يُنفَّذ)

> تصميم للاعتماد. لا تغييرات كبيرة في لوحة الأدمن قبل إغلاق المخاطر في القسم الأخير.

## المبادئ

1. **الدفتر مصدر الحقيقة.** كل رقم مالي يُشتق من `student_wallet_journals/postings` أو من الإسقاط `student_wallet_accounts` الذي تفرض triggers مطابقته للترحيلات. لا أرقام من الواجهة ولا من `Payment.amount` وحده.
2. **«الآن» منفصل عن «الفترة».** الأرصدة الحالية لقطة (`asOf`) لا تتأثر بالفلتر الزمني؛ الحركات التاريخية مجموع قيود داخل `[from, to)` بتوقيت UTC وتُعرض بتوقيت الرياض.
3. **هللات صحيحة** (`BigInt`) تُرسل كنصوص؛ لا Number ولا تقريب في الخادم.
4. **كل تقرير يحمل `asOf` ونسخة الحساب** ليُعاد إنتاجه.

## المؤشرات وصيغها

### أ. الالتزامات الحالية (لقطة)

| المؤشر | الصيغة | المصدر |
|---|---|---|
| إجمالي الأرصدة | Σ `balanceMinor` لحسابات `category ≠ PLATFORM` | accounts |
| متاح / محجوز / معلّق | Σ حسب `bucket` = AVAILABLE / RESERVED / PENDING | accounts |
| التزامات المكافآت | Σ `category = PROMOTIONAL` (كل الدلاء) | accounts |
| التزامات التعويض | Σ `category = COMPENSATION` | accounts |
| أرصدة الاسترجاع | Σ `category = REFUND` (صفر حاليًا لأن التحويل مقفل) | accounts |
| استرداد مكافآت مستحق | Σ `recoveryMinor` حيث `status = REVERSED` | cashback_awards |
| محافظ برصيد | count(wallets) حيث Σ متاح+محجوز+معلّق > 0 | accounts |
| حجوزات قيد المراجعة | count/Σ holds `RESERVED` + آخر حكم `walletFinality` | holds + payments.metadata |

### ب. الحركات خلال الفترة

| المؤشر | الصيغة (Σ `amountMinor` للقيود حسب `type`) |
|---|---|
| الكاش باك الممنوح | `CASHBACK` |
| الكاش باك الملغى | `CASHBACK_REVERSAL` + `RECOVERY_SETTLEMENT` |
| الهدايا / المسابقات / التعويضات / الخاصة | `ADJUSTMENT_CREDIT` مجمّعة بـ`adjustments.kind` عبر `adjustments.journalId` |
| الخصومات الإدارية | `ADJUSTMENT_DEBIT` |
| المستخدم في الشراء | `PURCHASE` + `CAPTURE` |
| المسترجع للمحفظة | `REFUND` |
| صافي الحركة | Σ `signedAmountMinor` |
| الحركات الإدارية بالموظف | adjustments حسب `requestedById/approvedById` والحالة (مع أسماء من users) |

تطابق إلزامي داخل التقرير: (رصيد بداية الفترة) + صافي الفترة = (رصيد نهاية الفترة)، حيث رصيد أي لحظة = Σ ترحيلات حتى تلك اللحظة. فرق ≠ 0 يظهر كخلل لا يُخفى.

### ج. أثر المكافآت على المبيعات

| المؤشر | الصيغة | المصدر |
|---|---|---|
| مبيعات ممولة بالمحفظة | Σ `totalMinor` و`walletMinor` و`externalMinor` لطلبات `FUNDED` | wallet_orders |
| نسبة الشراء بالمحفظة كاملًا / المختلط | count(`externalMinor = 0`) / count(`externalMinor > 0`) على كل الطلبات المكتملة | wallet_orders + payments PAID |
| المعسكرات الأكثر شراءً بالمحفظة | group by `courseId` | wallet_orders |
| تكلفة الكاش باك إلى الإيراد النقدي | Σ CASHBACK ÷ Σ مبالغ الدفعات الخارجية المدفوعة في الفترة | journals + payments |
| عودة الشراء | طلاب لديهم شراء بعد أول منحة (CASHBACK/ADJUSTMENT_CREDIT) خلال N يومًا | journals + payments — **مؤشر ارتباط لا سببية** |

### د. المطابقة المالية

- آخر `student_wallet_reconciliations` لكل محفظة، وعدد الفاشلة والمجمّدة.
- فحوص ليلية مقترحة (قراءة فقط): Σ ترحيلات = الإسقاط لكل حساب؛ Σ lots = الحسابات؛ كل `order FUNDED` له قيد PURCHASE أو CAPTURE واحد؛ كل `Payment PAID` لطلب محفظة له `order FUNDED`؛ كل `Payment REFUNDED` لطلب محفظة له قيد REFUND مساوٍ لـ`walletMinor`؛ حجوزات `RESERVED` لدفعة PAID/REFUNDED؛ دفعات بعلامات `walletSettlementReviewAt` / `refundedBeforeSettlementAt` / `gatewayPartialRefundAt`.
- النتيجة قائمة استثناءات بمرجع ومالك وحالة، **لا تصحيح آلي**.

## واجهات API المقترحة (كلها GET)

| المسار | الصلاحية |
|---|---|
| `GET /student-wallet/admin/reports/liabilities` | `wallet.reports` |
| `GET /student-wallet/admin/reports/activity?from&to&groupBy=day\|month` | `wallet.reports` |
| `GET /student-wallet/admin/reports/sales-impact?from&to` | `wallet.reports` + `finance:read` |
| `GET /student-wallet/admin/reports/reconciliation` | `wallet.audit.read` |
| `GET /student-wallet/admin/reports/admin-actions?from&to` | `wallet.audit.read` |
| `GET …/export?report=…&format=csv` | `wallet.export` (حد صفوف، حماية CSV formula injection بإضافة `'` أمام `= + - @`، سجل تدقيق لكل تصدير) |

لا بيانات شخصية في التقارير المجمّعة؛ الأسماء فقط في «الحركات الإدارية» و«التفاصيل» لمن يملك `wallet.details`. لا يرى المرشد أو السفير أي تقرير.

## الأداء

- اللقطة الحالية: `groupBy` على `student_wallet_accounts` (صف لكل حساب) — رخيصة.
- الفترات: فهرس `journals(createdAt, type)` مطلوب (غير موجود؛ الموجود `walletId+sequence` و`sourceId+type`) — يُضاف بهجرة إضافية قبل البناء.
- عند نمو الحجم: جدول ملخص يومي `wallet_daily_totals` يبنيه عامل ليلي من القيود (قابل لإعادة البناء)، مع إبقاء اللقطة الحالية من الإسقاط.
- رسوم بيانية فقط حيث تضيف قيمة: اتجاه الالتزام اليومي، الممنوح مقابل المستخدم، توزيع الأنواع.

## ما يجب إغلاقه قبل البناء

1. اعتماد سياسة الحجوزات (خيارات `streampay-finality.md`) — وإلا تقرير «الحجوزات» يعرض أموالًا عالقة بلا إجراء.
2. خطة P1–P3 في `docs/operations/wallet-release-safety.md` — التقارير تفترض قاعدة مهاجرة بقرار.
3. قرار الاسترداد الجزئي — يغيّر صيغ «المسترجع» و«الكاش باك الملغى».
4. تعريف «الإيراد» محاسبيًا لحصة المحفظة (هل الشراء بالمكافأة إيراد؟) — مطلوب لمؤشر «أثر المكافآت».

**تقدير:** API ومؤشرات أ+ب+د مع اختبارات قاعدة: متوسط. ج والتصدير والرسوم: متوسط إضافي. الملخص اليومي: عند الحاجة فقط.
