import { z } from 'zod';
import { BRAND } from '@etra/constants';
import { guidanceHolidaysSchema, guidanceBusinessCalendarSchema, DEFAULT_GUIDANCE_BUSINESS_CALENDAR } from '@etra/validators';

/**
 * كتالوج إعدادات المنصة — مصدر الحقيقة الوحيد.
 *
 * كل مفتاح يحمل مخطط zod وقيمة افتراضية ومجموعة، وعلامة `publicRead`
 * تحدّد ما يظهر للزوار (الأسعار واسم المتجر) مقابل ما يبقى للأدمن
 * (اسم البائع في الفاتورة). الجدول في القاعدة يحمل الفروق عن الافتراضي فقط،
 * فأي مفتاح جديد يعمل فوراً بلا هجرة.
 */

const sar = z.number().nonnegative().max(1_000_000);

export const SETTINGS_CATALOG = {
  'studentWallet.visible': {
    schema: z.boolean(), default: false, group: 'studentWallet', publicRead: false,
    label: 'إظهار محفظة الطالب',
  },
  'studentWallet.creditsEnabled': {
    schema: z.boolean(), default: false, group: 'studentWallet', publicRead: false,
    label: 'السماح بمنح أرصدة جديدة للطلاب',
  },
  'studentWallet.spendEnabled': {
    schema: z.boolean(), default: false, group: 'studentWallet', publicRead: false,
    label: 'السماح بالشراء بمحفظة الطالب',
  },
  'studentWallet.cashbackEnabled': {
    schema: z.boolean(), default: false, group: 'studentWallet', publicRead: false,
    label: 'تفعيل مكافآت الكاش باك',
  },
  'studentWallet.refundToWalletEnabled': {
    schema: z.boolean(), default: false, group: 'studentWallet', publicRead: false,
    label: 'تحويل أموال الاسترجاع الخارجية إلى رصيد (يتطلب اعتمادًا مستقلًا)',
  },
  'studentWallet.mixedSpendEnabled': {
    schema: z.boolean(), default: false, group: 'studentWallet', publicRead: false,
    label: 'السماح بالدفع المختلط بعد التحقق من عقد المزود',
  },
  'studentWallet.providerFinalityVerified': {
    schema: z.boolean(), default: false, group: 'studentWallet', publicRead: false,
    label: 'إثبات نهائية إغلاق الدفع الخارجي في بيئة الاختبار',
  },
  'studentWallet.holdReleaseEnabled': {
    schema: z.boolean(), default: false, group: 'studentWallet', publicRead: false,
    label: 'أداة تحرير حجوزات الدفع المختلط بموافقة ثنائية',
  },
  'studentWallet.latePaymentRefundEnabled': {
    schema: z.boolean(), default: false, group: 'studentWallet', publicRead: false,
    label: 'استرداد الدفع الخارجي المتأخر بموافقة ثنائية',
  },
  'studentWallet.allowlist': {
    schema: z.array(z.string().uuid()).max(100), default: [] as string[],
    group: 'studentWallet', publicRead: false, label: 'حسابات اختبار محفظة الطالب',
  },
  'studentWallet.cashbackRateBps': {
    schema: z.number().int().min(0).max(10_000), default: 0,
    group: 'studentWallet', publicRead: false, label: 'نسبة الكاش باك بنقاط الأساس (500 = 5٪)',
  },
  'studentWallet.cashbackCapMinor': {
    schema: z.string().regex(/^(0|[1-9]\d{0,10})$/), default: '0',
    group: 'studentWallet', publicRead: false, label: 'سقف الكاش باك للعملية بالهللة (صفر يوقف المنح)',
  },
  'studentWallet.cashbackDelayDays': {
    schema: z.number().int().min(7).max(365), default: 7,
    group: 'studentWallet', publicRead: false, label: 'أيام تعليق المكافأة (لا تقل عن 7)',
  },
  'studentWallet.cashbackExcludedCourseIds': {
    schema: z.array(z.string().uuid()).max(1000), default: [] as string[],
    group: 'studentWallet', publicRead: false, label: 'معسكرات مستثناة من الكاش باك',
  },
  'studentWallet.cashbackCourseOverrides': {
    schema: z.array(z.object({
      courseId: z.string().uuid(), rateBps: z.number().int().min(0).max(10_000),
      capMinor: z.string().regex(/^(0|[1-9]\d{0,10})$/),
      startsAt: z.string().datetime({ offset: true }).optional(),
      endsAt: z.string().datetime({ offset: true }).optional(),
    }).strict().refine((row) => !row.startsAt || !row.endsAt || Date.parse(row.startsAt) < Date.parse(row.endsAt), {
      message: 'نهاية عرض الكاش باك يجب أن تكون بعد بدايته',
    })).max(1000).refine((rows) => new Set(rows.map(row => row.courseId)).size === rows.length, {
      message: 'لا يمكن تكرار قاعدة المعسكر',
    }), default: [] as { courseId: string; rateBps: number; capMinor: string; startsAt?: string; endsAt?: string }[],
    group: 'studentWallet', publicRead: false, label: 'قواعد الكاش باك الخاصة بالمعسكرات',
  },
  // ⚠️ افتراضي فقط: الجدول في القاعدة يحمل الفروق، فإن كُتب صفّ لهذا المفتاح
  // فهو من يظهر في الإنتاج ولا يصله تعديل الكود.
  'store.name': {
    schema: z.string().trim().min(1).max(120),
    default: BRAND.legalName,
    group: 'store',
    publicRead: true,
    label: 'اسم المتجر',
  },
  'store.supportEmail': {
    schema: z.string().trim().email().or(z.literal('')),
    default: '',
    group: 'store',
    publicRead: true,
    label: 'بريد الدعم',
  },
  'plans.monthly.price': {
    schema: sar,
    default: 49,
    group: 'plans',
    publicRead: true,
    label: 'سعر الاشتراك الشهري (ر.س)',
  },
  'plans.monthly.name': {
    schema: z.string().trim().min(1).max(80),
    default: 'اشتراك شهري',
    group: 'plans',
    publicRead: true,
    label: 'اسم الخطة الشهرية',
  },
  'plans.yearly.price': {
    schema: sar,
    default: 499,
    group: 'plans',
    publicRead: true,
    label: 'سعر الاشتراك السنوي (ر.س)',
  },
  'plans.yearly.name': {
    schema: z.string().trim().min(1).max(80),
    default: 'اشتراك سنوي',
    group: 'plans',
    publicRead: true,
    label: 'اسم الخطة السنوية',
  },
  'auth.requireLoginOtp': {
    schema: z.boolean(),
    default: true,
    group: 'auth',
    publicRead: false,
    label: 'طلب رمز تحقق عند كل تسجيل دخول',
  },
  // بوابات استقبال الطلبات. `publicRead: true` لازمٌ هنا: الصفحة العامة هي من
  // يقرّر أن يعرض النموذج أو لوحة «مغلق»، فلا سبيل لها إلى المفتاح بدونه.
  //
  // ⚠️ من الثلاثة، `mentorOpen` وحده له حارسٌ حقيقي في الخادم
  // (`MentorApplicationsService.apply`). أما مسارا `/collaborate` فوجهتهما
  // نموذجا Jotform خارجيان لا يمرّان بنا، فإغلاقهما إخفاءُ عرضٍ لا منعُ إرسال:
  // من يحتفظ برابط Jotform يظل قادراً على الإرسال ما لم يُوقَف النموذج هناك.
  'registration.mentorOpen': {
    schema: z.boolean(),
    default: true,
    group: 'registration',
    publicRead: true,
    label: 'استقبال طلبات الانضمام كمرشد',
  },
  // فارغةٌ = استعمل النصّ القياسي في الواجهة. نصٌّ واحد لكل بوابة لا نصٌّ عام:
  // سبب إغلاق مقترحات المعسكرات غير سبب إغلاق طلبات المرشدين.
  'registration.mentorClosedNote': {
    schema: z.string().trim().max(300),
    default: '',
    group: 'registration',
    publicRead: true,
    label: 'رسالة إغلاق طلبات المرشدين (اختياري)',
  },
  // نموذج طلب الانضمام سفيراً — بوّابة حقيقية كالمرشد: الخادم يرفض الطلب
  // والبوّابة مغلقة (`AmbassadorsService.apply`)، لا إخفاءُ عرض فقط.
  'registration.ambassadorOpen': {
    schema: z.boolean(),
    default: true,
    group: 'registration',
    publicRead: true,
    label: 'استقبال طلبات الانضمام كسفير',
  },
  'registration.ambassadorClosedNote': {
    schema: z.string().trim().max(300),
    default: '',
    group: 'registration',
    publicRead: true,
    label: 'رسالة إغلاق طلبات السفراء (اختياري)',
  },
  'registration.bootcampProposalOpen': {
    schema: z.boolean(),
    default: true,
    group: 'registration',
    publicRead: true,
    label: 'استقبال مقترحات المعسكرات (نموذج خارجي)',
  },
  'registration.bootcampProposalClosedNote': {
    schema: z.string().trim().max(300),
    default: '',
    group: 'registration',
    publicRead: true,
    label: 'رسالة إغلاق مقترحات المعسكرات (اختياري)',
  },
  'registration.clubPartnershipOpen': {
    schema: z.boolean(),
    default: true,
    group: 'registration',
    publicRead: true,
    label: 'استقبال طلبات تعاون الأندية (نموذج خارجي)',
  },
  'registration.clubPartnershipClosedNote': {
    schema: z.string().trim().max(300),
    default: '',
    group: 'registration',
    publicRead: true,
    label: 'رسالة إغلاق طلبات تعاون الأندية (اختياري)',
  },
  // برنامج السفراء. الشرائح شهرية: عدد عمليات الشراء المؤهَّلة في الشهر
  // (مدفوعة، بعد الخصم، غير مستردّة) يحدّد مبلغ العمولة كاملاً. أربع شرائح
  // بمفاتيح منفصلة لأن لوحة الإعدادات تحرّر قيماً مفردة. عامّة القراءة:
  // صفحة البرنامج تعرضها للزائر كما هي.
  'ambassadors.tier1.minSales': {
    schema: z.number().int().min(1).max(10_000),
    default: 5,
    group: 'ambassadors',
    publicRead: true,
    label: 'الشريحة 1: أقل عدد عمليات في الشهر',
  },
  'ambassadors.tier1.amount': {
    schema: sar,
    default: 75,
    group: 'ambassadors',
    publicRead: true,
    label: 'الشريحة 1: مبلغ العمولة الشهرية (ر.س)',
  },
  'ambassadors.tier2.minSales': {
    schema: z.number().int().min(1).max(10_000),
    default: 10,
    group: 'ambassadors',
    publicRead: true,
    label: 'الشريحة 2: أقل عدد عمليات في الشهر',
  },
  'ambassadors.tier2.amount': {
    schema: sar,
    default: 150,
    group: 'ambassadors',
    publicRead: true,
    label: 'الشريحة 2: مبلغ العمولة الشهرية (ر.س)',
  },
  'ambassadors.tier3.minSales': {
    schema: z.number().int().min(1).max(10_000),
    default: 20,
    group: 'ambassadors',
    publicRead: true,
    label: 'الشريحة 3: أقل عدد عمليات في الشهر',
  },
  'ambassadors.tier3.amount': {
    schema: sar,
    default: 300,
    group: 'ambassadors',
    publicRead: true,
    label: 'الشريحة 3: مبلغ العمولة الشهرية (ر.س)',
  },
  'ambassadors.tier4.minSales': {
    schema: z.number().int().min(1).max(10_000),
    default: 30,
    group: 'ambassadors',
    publicRead: true,
    label: 'الشريحة 4: أقل عدد عمليات في الشهر',
  },
  'ambassadors.tier4.amount': {
    schema: sar,
    default: 450,
    group: 'ambassadors',
    publicRead: true,
    label: 'الشريحة 4: مبلغ العمولة الشهرية (ر.س)',
  },
  'ambassadors.minPayout': {
    schema: sar,
    default: 100,
    group: 'ambassadors',
    publicRead: true,
    label: 'أقل رصيد يمكن طلب صرفه (ر.س)',
  },
  // مفتاح إيقاف طارئ لمحادثات السفراء (المجموعة والمراسلة الخاصة معاً).
  'ambassadors.chatEnabled': {
    schema: z.boolean(),
    default: true,
    group: 'ambassadors',
    publicRead: false,
    label: 'تفعيل محادثات السفراء (المجموعة والتواصل مع الإدارة)',
  },
  // سياسة خصم السفير الشخصي. مجموعة مستقلة لا يحرّرها محرّر الإعدادات العام:
  // تُعدَّل من «برنامج السفراء ← خصم السفراء» حيث يُسجَّل كل تغيير في سجل
  // التدقيق (`AmbassadorDiscountService.updatePolicy`).
  'ambassadorPerks.personalDiscountEnabled': {
    schema: z.boolean(),
    default: true,
    group: 'ambassadorPerks',
    publicRead: false,
    label: 'تفعيل خصم السفير الشخصي',
  },
  'ambassadorPerks.personalDiscountPercent': {
    schema: z.number().min(1).max(100),
    default: 25,
    group: 'ambassadorPerks',
    publicRead: false,
    label: 'نسبة خصم السفير الشخصي (٪) للأكواد الجديدة',
  },
  'ambassadorPerks.personalDiscountMaxUses': {
    schema: z.number().int().min(0).max(10_000),
    default: 0,
    group: 'ambassadorPerks',
    publicRead: false,
    label: 'أقصى عدد مرات استخدام الكود الشخصي (0 = بلا حدّ أثناء العضوية)',
  },
  'ambassadorPerks.personalDiscountCombineWithStudent': {
    schema: z.boolean(),
    default: false,
    group: 'ambassadorPerks',
    publicRead: false,
    label: 'جمع خصم السفير الشخصي مع خصم الطالب الجامعي',
  },
  'finance.mentorSharePct': {
    schema: z.number().min(0).max(100),
    default: 40,
    group: 'finance',
    publicRead: false,
    label: 'حصة المرشد من إيراد معسكراته (٪)',
  },
  // خصم الطالب الجامعي الموثَّق. هنا لا في متغيّر بيئة: الرقم تجاري يتغيّر
  // بقرار تسويقي لا بنشر، والكتالوج يحمل الفروق في القاعدة بلا هجرة.
  // القيمة **لا تُقرأ في المتصفّح** (`publicRead: false`): الخصم يُحسب على
  // الخادم وحده، وكشف النسبة للواجهة يغري بحسابها هناك فيفترق الرقمان.
  'finance.studentDiscountPct': {
    schema: z.number().min(0).max(100),
    default: 20,
    group: 'finance',
    publicRead: false,
    label: 'خصم الطالب الجامعي الموثَّق (٪)',
  },
  // عمر رابط الدفع: بعده لا تقبل البوابة دفعاً جديداً عليه (`valid_until`)،
  // فلا يُدفع رابطٌ قديم بسعر أو كوبون أو موعد إقفال تغيّر بعده.
  'payments.checkout.ttlMinutes': {
    schema: z.number().int().min(15).max(1440),
    default: 60,
    group: 'finance',
    publicRead: false,
    label: 'صلاحية رابط الدفع (دقيقة)',
  },
  // الدفعات الجارية لحظة إيقاف الرابط قد تكتمل بعده (توثيق StreamPay)، فلا
  // يُحرَّر حجز الكوبون قبل هذه المهلة من الإيقاف المؤكَّد.
  'payments.checkout.lateSettlementGraceHours': {
    schema: z.number().int().min(1).max(168),
    default: 24,
    group: 'finance',
    publicRead: false,
    label: 'مهلة تحرير حجز الكوبون بعد إيقاف الرابط (ساعة)',
  },
  // مفتاح طوارئ للحقل الوحيد غير المُتحقَّق منه في مسار الشراء: إن رفضت
  // StreamPay `valid_until` يُطفأ فوراً بلا إعادة نشر، فتعود الروابط كروابط
  // 1.39 (بلا انتهاء لدى البوابة، ولا إعادة استعمال ولا تذكير، وحجزها باقٍ).
  'payments.checkout.sendLinkExpiry': {
    schema: z.boolean(),
    default: true,
    group: 'finance',
    publicRead: false,
    label: 'إرسال صلاحية رابط الدفع إلى البوابة (valid_until)',
  },
  // مفتاح الإيقاف لمهمة روابط الدفع. `off`: لا نداء للبوابة ولا تحرير حجز.
  // `dry-run` (الافتراضي): قراءةٌ فقط — يُسجَّل ما كان سيُوقف، وتُحرَّر حجوز
  // روابط 1.40.0 حين تؤكّد البوابة انقضاءها ولا مال محصَّل. `live`: يُوقف
  // الروابط فعلاً (PATCH) — **لا يُفعَّل إلا بقرار صريح** بعد قراءة التقرير.
  'payments.checkout.linkDeactivationMode': {
    schema: z.enum(['off', 'dry-run', 'live']),
    default: 'dry-run',
    group: 'finance',
    publicRead: false,
    label: 'إيقاف روابط الدفع لدى البوابة (off | dry-run | live)',
  },
  // أقلّ مبلغ نهائي (بعد كل خصم) تُتاح عنده تابي، بالهللة — والحدّ شامل:
  // 10100 ⇒ ١٠١ ريال فأكثر. إعدادٌ لا ثابت: قرار تجاري يتغيّر بلا نشر، ويُقرأ
  // في **كل** نقطة تقرّر الأهلية (`PaymentEligibilityService`). لا يمسّ دفعات
  // تابي القائمة: يُفحص عند فتح جلسة جديدة وحده، لا عند التحصيل أو الاسترداد.
  // الحدّ الأدنى للمخطط ريال واحد: تابي نفسها لا تقبل أقلّ منه.
  'payments.tabby.minAmountMinor': {
    schema: z.number().int().min(100).max(100_000_000),
    default: 10_100,
    group: 'finance',
    publicRead: false,
    label: 'أقل مبلغ نهائي للتقسيط مع تابي (بالريال السعودي)',
    // يُخزَّن هللات صحيحة ويُعرض ويُدخَل ريالاً: لوحة الأدمن تحوّل بالدالة
    // المشتركة `sarToMinor`، فلا يُكتب 101 حيث المقصود 10100.
    adminFormat: 'sarMinor',
  },
  // عدد الروابط في كل دورة (كل ٥ دقائق) — يحدّ ضغط الترحيل على البوابة.
  'payments.checkout.linkDeactivationBatchSize': {
    schema: z.number().int().min(1).max(200),
    default: 25,
    group: 'finance',
    publicRead: false,
    label: 'عدد روابط الدفع في كل دورة مراجعة',
  },
  // مدة صلاحية التوثيق قبل إعادة التحقق — الطالب يتخرّج، والخصم الدائم
  // لغير المستحق لا سبيل لاكتشافه لاحقاً.
  'student.verificationMonths': {
    schema: z.number().int().min(1).max(60),
    default: 12,
    group: 'student',
    publicRead: false,
    label: 'مدة صلاحية التوثيق الطلابي (شهراً)',
  },
  // ضوابط الرفع عبر المنصة. هنا لا في متغيّر بيئة: الرقم قرار تشغيلي يتغيّر
  // بحسب فاتورة Bunny لا بنشر جديد. بالميغابايت لا بالبايت — الأدمن يكتبه
  // بيده في اللوحة، و«2048» أقرأ من «2147483648».
  'video.maxUploadMb': {
    schema: z.number().int().min(1).max(20_000),
    default: 2048,
    group: 'video',
    publicRead: false,
    label: 'أكبر حجم لمقطع يُرفع عبر المنصة (ميغابايت)',
  },
  // سقف المقاطع الحيّة (قيد المراجعة + معتمدة) لكل مرشد. الرفع عبر المنصة
  // استثناءٌ حين يتعذّر يوتيوب، والسقف هو ما يمنع تحوّله إلى عادة تُراكم
  // فاتورة التخزين والحزمة.
  'video.mentorQuota': {
    schema: z.number().int().min(0).max(1000),
    default: 10,
    group: 'video',
    publicRead: false,
    label: 'أقصى عدد مقاطع مرفوعة لكل مرشد',
  },
  // مفتاح الإيقاف العام لـ«إرشاد إترا»: `false` ⇒ كل مسارات الإرشاد 404 (عدا
  // استعادة المنح وحالة الإطلاق للأدمن). وحتى `true` لا يفتح شيئاً وحده: الوصول
  // بحسب حالة المسار والمنح. لا `publicRead`: الواجهة تسأل `/guidance-availability`.
  //
  // ⚠️ اسم جديد عمداً، لا `guidance.enabled`: إصدارات ≤1.51.1 تقرأ ذلك المفتاح
  // فتفتح الإرشاد للجميع بلا منح. ببقائه `false` إلى الأبد يبقى الرجوع إلى نسخة
  // قديمة مغلقاً دون اعتماد على تذكّر المشغّل إطفاء شيء قبله.
  'guidance.service.enabled': {
    schema: z.boolean(),
    default: false,
    group: 'guidance',
    publicRead: false,
    label: 'تشغيل «إرشاد إترا» (مفتاح الإيقاف العام — الوصول بحسب حالة المسار والمنح)',
  },
  // حدّ محاولات التقييم المكتملة لكل حساب خلال ٣٠ يوماً — الإعادة المتكررة
  // تستنزف بنك الأسئلة المتكافئة وتحوّل التقييم إلى حفظ للإجابات (§15).
  'guidance.assessment.maxPer30Days': {
    schema: z.number().int().min(1).max(20),
    default: 3,
    group: 'guidance',
    publicRead: false,
    label: 'أقصى عدد تقييمات إرشاد مكتملة لكل حساب خلال ٣٠ يوماً',
  },
  // الجلسة التعريفية المجانية (١٥ دقيقة) — قيم تشغيلية تتغيّر بقرار لا بنشر.
  'guidance.intro.cancelHours': {
    schema: z.number().int().min(1).max(168),
    default: 24,
    group: 'guidance',
    publicRead: false,
    label: 'الإلغاء المجاني للجلسة التعريفية قبل الموعد بـ(ساعة)',
  },
  'guidance.intro.noShowCooldownDays': {
    schema: z.number().int().min(0).max(365),
    default: 30,
    group: 'guidance',
    publicRead: false,
    label: 'منع الحجز المجاني بعد الغياب أو الإلغاء المتأخر (يوماً)',
  },
  'guidance.intro.dailyCap': {
    schema: z.number().int().min(1).max(500),
    default: 20,
    group: 'guidance',
    publicRead: false,
    label: 'أقصى عدد جلسات تعريفية في اليوم الواحد',
  },
  'guidance.intro.minLeadHours': {
    schema: z.number().int().min(0).max(72),
    default: 3,
    group: 'guidance',
    publicRead: false,
    label: 'أقل مهلة بين الحجز وموعد الجلسة التعريفية (ساعة)',
  },
  // جلسات الباقة مع المرشد (§31): الإلغاء وإعادة الجدولة المجانيان، ومهلة الحضور.
  'guidance.sessions.cancelHours': {
    schema: z.number().int().min(1).max(168),
    default: 24,
    group: 'guidance',
    publicRead: false,
    label: 'الإلغاء وإعادة الجدولة لجلسة الباقة بلا استهلاك قبل الموعد بـ(ساعة)',
  },
  'guidance.sessions.minLeadHours': {
    schema: z.number().int().min(0).max(72),
    default: 12,
    group: 'guidance',
    publicRead: false,
    label: 'أقل مهلة بين حجز جلسة الباقة وموعدها (ساعة)',
  },
  'guidance.sessions.noShowGraceMinutes': {
    schema: z.number().int().min(5).max(30),
    default: 10,
    group: 'guidance',
    publicRead: false,
    label: 'مهلة الحضور قبل تسجيل غياب الطالب عن جلسة الباقة (دقيقة)',
  },
  // أسئلة الطالب لمرشده ومستوى الخدمة (§32): ساعات العمل الأحد–الخميس ٩–٥ بتوقيت الرياض.
  'guidance.inquiries.maxOpen': {
    schema: z.number().int().min(1).max(20),
    default: 3,
    group: 'guidance',
    publicRead: false,
    label: 'أقصى عدد أسئلة مفتوحة للطالب مع مرشده في الاشتراك الواحد',
  },
  'guidance.sla.calendar': {
    schema: guidanceBusinessCalendarSchema,
    default: DEFAULT_GUIDANCE_BUSINESS_CALENDAR,
    group: 'guidance',
    publicRead: false,
    label: 'تقويم ساعات عمل الإرشاد بتوقيت الرياض — يثبت مع السؤال الجديد',
  },
  'guidance.reviews.responseHours': {
    schema: z.number().int().min(1).max(120).nullable(),
    default: null,
    group: 'guidance',
    publicRead: false,
    label: 'مهلة مراجعة التسليمات الجديدة (ساعة عمل) — فارغ حتى الاتفاق مع المرشد',
  },
  'guidance.sla.holidays': {
    schema: guidanceHolidaysSchema,
    default: '',
    group: 'guidance',
    publicRead: false,
    label: 'إجازات رسمية تُستثنى من ساعات عمل مستوى الخدمة (تواريخ 2026-09-23 بفواصل)',
  },
  // اكتشاف التعثّر (§33): أيام لا تُحتسب غياباً — إجازات طويلة أو عطل عام في المنصة.
  'guidance.risk.excludedDays': {
    schema: guidanceHolidaysSchema,
    default: '',
    group: 'guidance',
    publicRead: false,
    label: 'أيام تُستثنى من حساب غياب نشاط الطالب (تواريخ 2026-09-23 بفواصل)',
  },
  // لوحة الإدارة (§34): أساس تقدير تكلفة الجلسات المنفَّذة. صفر = غير محدّدة، فلا يُعرض تقدير.
  'guidance.cost.sessionHourRate': {
    schema: z.number().min(0).max(5000),
    default: 0,
    group: 'guidance',
    publicRead: false,
    label: 'تكلفة ساعة جلسة المرشد بالريال — لتقدير تكلفة الجلسات في لوحة الإرشاد (٠ = غير محدّدة)',
  },
  // مقعد المسار محجوز لمن بدأ الدفع هذه المدة، ثم يعود متاحاً لغيره.
  'guidance.checkout.holdMinutes': {
    schema: z.number().int().min(5).max(180),
    default: 30,
    group: 'guidance',
    publicRead: false,
    label: 'مدة حجز مقعد المسار أثناء الدفع (دقيقة)',
  },
  'invoice.sellerName': {
    schema: z.string().trim().min(1).max(200),
    default: BRAND.legalName,
    group: 'invoice',
    publicRead: false,
    label: 'الاسم النظامي للبائع',
  },
} as const;

export type SettingKey = keyof typeof SETTINGS_CATALOG;

export type SettingValues = {
  [K in SettingKey]: z.infer<(typeof SETTINGS_CATALOG)[K]['schema']>;
};

/** Disabled tiers are omitted; every active tier must raise both thresholds. */
export function validAmbassadorTierOrder(values: SettingValues): boolean {
  const tiers = ([1, 2, 3, 4] as const)
    .map((i) => ({
      minSales: values[`ambassadors.tier${i}.minSales`],
      amount: values[`ambassadors.tier${i}.amount`],
    }))
    .filter((tier) => tier.amount > 0);
  return tiers.every(
    (tier, i) =>
      i === 0 ||
      (tier.minSales > tiers[i - 1]!.minSales &&
        tier.amount > tiers[i - 1]!.amount),
  );
}

export const SETTING_KEYS = Object.keys(SETTINGS_CATALOG) as SettingKey[];

export function isSettingKey(key: string): key is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTINGS_CATALOG, key);
}

/** مخطط جسم التحديث: كائن جزئي بمفاتيح الكتالوج فقط. */
export const updateSettingsSchema = z
  .object(
    Object.fromEntries(
      SETTING_KEYS.map((key) => [key, SETTINGS_CATALOG[key].schema.optional()]),
    ) as {
      [K in SettingKey]: z.ZodOptional<(typeof SETTINGS_CATALOG)[K]['schema']>;
    },
  )
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'لا توجد إعدادات للتحديث',
  });

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
