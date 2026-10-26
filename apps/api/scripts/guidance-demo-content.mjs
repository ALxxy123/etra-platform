/** Local R1 fixture content only. Owners review/adapt it before any public release. */
import {
  GUIDANCE_LAB_POLICY,
  guidancePackageVersionContentSchema,
  isEntitlementAvailable,
  isGuidancePackageTierAvailable,
} from '@etra/validators';
import { DEMO_REQUIREMENTS } from './guidance-demo-questions.mjs';
const P = 'demo-';

export function assertLocalDemoDatabase(connectionString, environment) {
  if (environment === 'production') throw new Error('بذرة الإرشاد للتجربة المحلية فقط؛ الإنتاج مرفوض.');
  const host = new URL(connectionString).hostname;
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new Error(`قاعدة ${host} ليست محلية؛ لا يوجد تجاوز للعمل على قاعدة بعيدة.`);
  }
}

// ─────────────────────────────── المهارات ───────────────────────────────

export const SKILLS = [
  ['http', 'HTTP وبروتوكولات الويب', 'الطلب والاستجابة، الرموز، الترويسات، والتخزين المؤقت.'],
  ['api-design', 'تصميم API', 'الموارد، الإصدارات، الأخطاء، والتوثيق.'],
  ['databases', 'قواعد البيانات العلائقية', 'النمذجة، الفهارس، المعاملات، والقيود.'],
  ['auth', 'المصادقة والتفويض', 'الجلسات، الرموز، والصلاحيات.'],
  ['testing', 'الاختبارات', 'اختبارات الوحدة والتكامل وحالات الحدود.'],
  ['git', 'Git والتعاون', 'الفروع، الـcommits الواضحة، ومراجعة الكود.'],
  ['containers', 'الحاويات', 'بناء صورة وتشغيل الخدمة وتبعياتها.'],
  ['security', 'الأمان والمراقبة', 'التحقق من المدخلات، الأسرار، والسجلات.'],
  ['python', 'Python لتحليل البيانات', 'pandas والتعامل مع الجداول.'],
  ['sql', 'SQL التحليلي', 'التجميع، الربط، ودوال النوافذ.'],
  ['data-cleaning', 'تنظيف البيانات', 'القيم الناقصة، التكرار، والقيم الشاذة.'],
  ['visualization', 'التصوير البياني', 'اختيار الرسم المناسب وقراءته.'],
  ['statistics', 'أساسيات الإحصاء', 'التوزيعات، الارتباط، وحدود الاستنتاج.'],
  ['storytelling', 'عرض النتائج', 'تحويل التحليل إلى توصية مدعومة.'],
];

const CODE_RUBRIC = {
  key: 'code',
  title: 'Rubric المشروع البرمجي',
  passingScore: 70,
  criteria: [
    { title: 'صحة الوظائف', weight: 35, isCritical: true, description: 'السلوك المطلوب يعمل بما فيه حالات الحدود.' },
    { title: 'التصميم', weight: 20, isCritical: false, description: 'فصل المسؤوليات ووضوح الواجهات.' },
    { title: 'الاختبارات', weight: 20, isCritical: false, description: 'اختبارات تثبت السلوك الحرج.' },
    { title: 'الأمان', weight: 15, isCritical: true, description: 'لا أسرار في الكود، ومدخلات مُتحقَّق منها.' },
    { title: 'التوثيق والعرض', weight: 10, isCritical: false, description: 'README يشرح التشغيل والقرارات.' },
  ],
};

const ANALYSIS_RUBRIC = {
  key: 'analysis',
  title: 'Rubric التحليل',
  passingScore: 70,
  criteria: [
    { title: 'صحة التحليل', weight: 30, isCritical: true, description: 'الأرقام صحيحة والطريقة مناسبة للسؤال.' },
    { title: 'قابلية إعادة التشغيل', weight: 20, isCritical: true, description: 'الـNotebook يعمل من البداية إلى النهاية.' },
    { title: 'المنهجية', weight: 20, isCritical: false, description: 'تنظيف موثّق وافتراضات معلنة.' },
    { title: 'عرض النتائج', weight: 15, isCritical: false, description: 'رسوم واضحة وتوصية مفهومة.' },
    { title: 'حدود البيانات', weight: 15, isCritical: false, description: 'لا خلط بين الارتباط والسببية.' },
  ],
};

function baseTracks(skill) {
  return [
    {
      slug: `${P}backend-web`,
      title: 'تطوير Backend للويب',
      family: 'PROGRAMMING',
      summary: 'من أساسيات HTTP إلى خدمة API موثّقة ومختبرة وجاهزة للنشر.',
      content: {
        changeNote: 'بذرة تجريبية — يستبدلها مالك المسار',
        requirements: DEMO_REQUIREMENTS[`${P}backend-web`],
        levels: [
          { key: 'L1', title: 'أساسيات الخادم', description: 'HTTP وتصميم API وقواعد البيانات.' },
          { key: 'L2', title: 'خدمة جاهزة للإنتاج', description: 'المصادقة والاختبارات والحاويات والأمان.' },
        ],
        skills: [
          { skillId: skill('http'), levelKey: 'L1', targetLevel: 3 },
          { skillId: skill('api-design'), levelKey: 'L1', targetLevel: 3 },
          { skillId: skill('databases'), levelKey: 'L1', targetLevel: 3 },
          { skillId: skill('git'), levelKey: 'L1', targetLevel: 3 },
          { skillId: skill('auth'), levelKey: 'L2', targetLevel: 3 },
          { skillId: skill('testing'), levelKey: 'L2', targetLevel: 3 },
          { skillId: skill('containers'), levelKey: 'L2', targetLevel: 2 },
          { skillId: skill('security'), levelKey: 'L2', targetLevel: 3 },
        ],
        prerequisites: [
          { skillId: skill('api-design'), requiresSkillId: skill('http') },
          { skillId: skill('auth'), requiresSkillId: skill('api-design') },
          { skillId: skill('testing'), requiresSkillId: skill('api-design') },
          { skillId: skill('security'), requiresSkillId: skill('auth') },
        ],
        rubrics: [CODE_RUBRIC],
        milestones: [
          {
            key: 'rest-basics',
            levelKey: 'L1',
            title: 'خدمة REST أولى',
            problem: 'فريق يحتاج خدمة تعرض قائمة مواعيد وتضيف موعداً جديداً عبر HTTP.',
            expectedOutput: 'خدمة تعمل محلياً بمسارين موثّقين ورموز استجابة صحيحة.',
            concept: 'الموارد والأفعال، رموز 2xx/4xx/5xx، وشكل الخطأ الموحّد.',
            practice: 'ابنِ GET /appointments وPOST /appointments بتحقق من المدخلات.',
            acceptanceCriteria: 'مدخل ناقص يعيد 400 برسالة واضحة، والنجاح يعيد 201 بالمورد.',
            mentorInsight: 'السياق: فرق كثيرة تعيد 200 لكل شيء. القرار: رموز دقيقة. السبب: العميل يبني منطقه عليها. النتيجة: أعطال أقل في الواجهة.',
            estimatedHours: 6,
            evidenceTypes: ['GIT_COMMIT'],
            rubricKey: 'code',
            isRequired: true,
            skillIds: [skill('http'), skill('api-design'), skill('git')],
            resources: [{ title: 'MDN — HTTP', url: 'https://developer.mozilla.org/docs/Web/HTTP' }],
            challenges: [
              {
                key: 'baseline-backend',
                title: 'التحدي الأساسي: مسار واحد باختبار',
                prompt: 'في مستودع جديد، ابنِ مساراً يعيد قائمة ثابتة من ثلاثة مواعيد، واكتب اختباراً واحداً يثبت شكل الاستجابة. سلّم رابط commit محدد.',
                evidenceTypes: ['GIT_COMMIT'],
                rubricKey: 'code',
                isBaseline: true,
              },
            ],
          },
          {
            key: 'booking-api',
            levelKey: 'L1',
            title: 'API حجز بلا حجز مزدوج',
            problem: 'حجزان متزامنان للموعد نفسه ينجحان معاً فيتضرّر العميل.',
            expectedOutput: 'API حجز موثّق يرفض الحجز الثاني للمورد نفسه.',
            concept: 'المعاملات، القيود الفريدة، ومنع تكرار الأثر (Idempotency).',
            practice: 'اربط الخدمة بقاعدة بيانات وأضف قيداً فريداً على (المورد، الوقت).',
            acceptanceCriteria: 'اختبار يرسل طلبين متزامنين فينجح واحد ويُرفض الآخر بـ409.',
            mentorInsight: 'السياق: فحص «هل الموعد متاح؟» ثم إدراج ليس ذرياً. القرار: القاعدة تحكم بالقيد. السبب: التطبيق لا يرى الطلب الموازي. النتيجة: لا حجز مزدوج مهما زاد الحمل.',
            estimatedHours: 8,
            evidenceTypes: ['GIT_COMMIT', 'ARCHITECTURE_DOC'],
            rubricKey: 'code',
            isRequired: true,
            skillIds: [skill('api-design'), skill('databases')],
            resources: [],
            challenges: [
              {
                key: 'concurrent-booking',
                title: 'حجزان متزامنان',
                prompt: 'اكتب اختباراً يرسل حجزين متزامنين للمورد نفسه، وأثبت أن واحداً فقط ينجح. اشرح في README لماذا لا يكفي الفحص في التطبيق.',
                evidenceTypes: ['GIT_COMMIT'],
                rubricKey: 'code',
                isBaseline: false,
              },
            ],
          },
          {
            key: 'auth-and-tests',
            levelKey: 'L2',
            title: 'مصادقة وصلاحيات مختبرة',
            problem: 'أي مستخدم يستطيع إلغاء حجز غيره بتغيير المعرّف في الرابط.',
            expectedOutput: 'مصادقة بالرموز وفحص ملكية لكل عملية، مع اختبارات للحالات الممنوعة.',
            concept: 'الفرق بين المصادقة والتفويض، وفحص الملكية على الخادم.',
            practice: 'أضف دخولاً وحارس ملكية على إلغاء الحجز.',
            acceptanceCriteria: 'مستخدم يغيّر المعرّف لحجز غيره يحصل على 404 لا بيانات.',
            estimatedHours: 10,
            evidenceTypes: ['GIT_COMMIT'],
            rubricKey: 'code',
            isRequired: true,
            skillIds: [skill('auth'), skill('testing'), skill('security')],
            resources: [{ title: 'OWASP — Broken Access Control', url: 'https://owasp.org/Top10/A01_2021-Broken_Access_Control/' }],
            challenges: [],
          },
          {
            key: 'containerize',
            levelKey: 'L2',
            title: 'تشغيل الخدمة في حاوية',
            problem: 'الخدمة تعمل على جهاز المطوّر وحده.',
            expectedOutput: 'Dockerfile وملف تشغيل للخدمة وقاعدتها، وتعليمات في README.',
            acceptanceCriteria: 'أمر واحد يشغّل الخدمة وقاعدتها من الصفر على جهاز نظيف.',
            estimatedHours: 5,
            evidenceTypes: ['GIT_COMMIT', 'DEMO_LINK'],
            rubricKey: 'code',
            isRequired: false,
            skillIds: [skill('containers')],
            resources: [],
            challenges: [],
          },
        ],
      },
    },
    {
      slug: `${P}data-analysis`,
      title: 'تحليل البيانات باستخدام Python وSQL',
      family: 'DATA_ANALYTICS',
      summary: 'من تنظيف بيانات حقيقية إلى توصية مدعومة بالأدلة وحدودها.',
      content: {
        changeNote: 'بذرة تجريبية — يستبدلها مالك المسار',
        requirements: DEMO_REQUIREMENTS[`${P}data-analysis`],
        levels: [
          { key: 'L1', title: 'أساسيات التحليل', description: 'SQL وpandas والتنظيف.' },
          { key: 'L2', title: 'من التحليل إلى القرار', description: 'الإحصاء والتصوير وعرض النتائج.' },
        ],
        skills: [
          { skillId: skill('sql'), levelKey: 'L1', targetLevel: 3 },
          { skillId: skill('python'), levelKey: 'L1', targetLevel: 3 },
          { skillId: skill('data-cleaning'), levelKey: 'L1', targetLevel: 3 },
          { skillId: skill('statistics'), levelKey: 'L2', targetLevel: 2 },
          { skillId: skill('visualization'), levelKey: 'L2', targetLevel: 3 },
          { skillId: skill('storytelling'), levelKey: 'L2', targetLevel: 3 },
        ],
        prerequisites: [
          { skillId: skill('data-cleaning'), requiresSkillId: skill('python') },
          { skillId: skill('visualization'), requiresSkillId: skill('data-cleaning') },
          { skillId: skill('storytelling'), requiresSkillId: skill('visualization') },
        ],
        rubrics: [ANALYSIS_RUBRIC],
        milestones: [
          {
            key: 'sql-exploration',
            levelKey: 'L1',
            title: 'استكشاف البيانات بـSQL',
            problem: 'إدارة المتجر تسأل: أي الشرائح تراجع نشاطها في آخر ربع؟',
            expectedOutput: 'استعلامات موثّقة تجيب عن السؤال مع جدول نتائج.',
            concept: 'التجميع، الربط، ودوال النوافذ للمقارنة بين الفترات.',
            acceptanceCriteria: 'كل رقم في الجدول قابل للإعادة من استعلام محفوظ.',
            estimatedHours: 6,
            evidenceTypes: ['NOTEBOOK', 'DATASET'],
            rubricKey: 'analysis',
            isRequired: true,
            skillIds: [skill('sql')],
            resources: [],
            challenges: [
              {
                key: 'baseline-data',
                title: 'التحدي الأساسي: سؤال واحد بجدول واحد',
                prompt: 'أنشئ جدول مبيعات اصطناعياً بأعمدة month,amount وصفوف (1,100)، (1,50)، (2,80). احسب الإجمالي لكل شهر وأبرز الشهر الأعلى، في Notebook يعمل من البداية. اشرح أثر صف مكرر قبل اتخاذ قرار حذفه.',
                evidenceTypes: ['NOTEBOOK'],
                rubricKey: 'analysis',
                isBaseline: true,
              },
            ],
          },
          {
            key: 'cleaning',
            levelKey: 'L1',
            title: 'تنظيف بيانات ناقصة ومتحيّزة',
            problem: 'البيانات فيها قيم ناقصة وتكرار وفترة غير ممثّلة.',
            expectedOutput: 'Notebook قابل لإعادة التشغيل يوثّق كل قرار تنظيف.',
            concept: 'أنواع النقص، وأثر الحذف مقابل التعويض على النتيجة.',
            acceptanceCriteria: 'كل قرار تنظيف مكتوب بسببه، وعدد الصفوف قبل وبعد ظاهر.',
            estimatedHours: 8,
            evidenceTypes: ['NOTEBOOK'],
            rubricKey: 'analysis',
            isRequired: true,
            skillIds: [skill('python'), skill('data-cleaning')],
            resources: [{ title: 'pandas — Working with missing data', url: 'https://pandas.pydata.org/docs/user_guide/missing_data.html' }],
            challenges: [],
          },
          {
            key: 'insight-report',
            levelKey: 'L2',
            title: 'تفسير تراجع نشاط شريحة',
            problem: 'المطلوب توصية للإدارة حول سبب التراجع وما يمكن فعله.',
            expectedOutput: 'لوحة أو تقرير برسوم واضحة وتوصية مع حدود البيانات.',
            acceptanceCriteria: 'التقرير لا يخلط بين الارتباط والسببية ويذكر حدود البيانات صراحة.',
            mentorInsight: 'السياق: رسم يُظهر تزامن حدثين. القرار: لا ادعاء سببية بلا تصميم يسمح بها. السبب: العوامل المشتركة. النتيجة: توصية تجريبية قابلة للاختبار بدل استنتاج قاطع.',
            estimatedHours: 10,
            evidenceTypes: ['NOTEBOOK', 'DASHBOARD'],
            rubricKey: 'analysis',
            isRequired: true,
            skillIds: [skill('statistics'), skill('visualization'), skill('storytelling')],
            resources: [],
            challenges: [],
          },
        ],
      },
    },
  ];
}

/**
 * الباقات الثلاث بأسعار الإطلاق المقترحة في الوثيقة (§08–§11) — فرضية تسعير
 * لا سعر نهائي. Basic/Pro تعرضان مساحة اللابات الحالية فقط؛ Ultimate مسودة
 * حتى اكتمال الخدمات المهنية وطلب تبديل المرشد. لا حوسبة مستضافة للبيع.
 */
const BASE_PACKAGES = [
  {
    slug: 'basic', name: 'Basic', tier: 'BASIC', sortOrder: 1,
    description: 'تقدّم مركّز على فجوة محددة.',
    content: {
      price: 349, durationWeeks: 4,
      summary: 'التقييم وملف المهارات وتشخيص المرشد وخطة Sprint، مع محتوى مصغّر وممارسة موجّهة وتحديات.',
      outcome: 'Mini Project أو Artifact يعالج فجوة محددة',
      entitlements: [
        { key: 'mentor.sessions.total', value: 2 },
        { key: 'mentor.response_business_hours', value: 48 },
        { key: 'mentor.session_minutes', value: 30 },
        { key: 'project.resubmission_cycles', value: 1 },
      ],
    },
  },
  {
    slug: 'pro', name: 'Pro', tier: 'PRO', sortOrder: 2,
    description: 'إتمام نطاق مستوى واحد بمشروع نهائي معياري.',
    content: {
      price: 749, durationWeeks: 8,
      summary: 'أساس Basic مع خطة أوسع وتحديات متقدّمة، وتحليل تقدّم وتقييم نهائي وتقرير مهارات مفصّل.',
      outcome: 'مشروع نهائي معياري يثبت مخرجات مستوى واحد',
      entitlements: [
        { key: 'mentor.sessions.total', value: 4 },
        { key: 'mentor.response_business_hours', value: 24 },
        { key: 'mentor.direct_messaging', value: 1 },
        { key: 'mentor.session_minutes', value: 30 },
        { key: 'project.resubmission_cycles', value: 2 },
      ],
    },
  },
  {
    slug: 'ultimate', name: 'Ultimate', tier: 'ULTIMATE', sortOrder: 3,
    description: 'مشروع مهني ومسار أوسع.',
    content: {
      price: 949, durationWeeks: 12,
      summary: 'ما في Pro مع مراجعة أسبوعية موجزة وأولوية المطابقة، وسبع جلسات مباشرة منها جلسة دفاع.',
      outcome: 'Professional Capstone من السيناريو حتى العرض والنشر',
      entitlements: [
        { key: 'mentor.sessions.total', value: 7 },
        { key: 'mentor.response_business_hours', value: 8 },
        { key: 'mentor.direct_messaging', value: 1 },
        { key: 'mentor.session_minutes', value: 30 },
        { key: 'mentor.switch_requests', value: 1 },
        { key: 'project.resubmission_cycles', value: 3 },
        { key: 'project.defense', value: 1 },
      ],
    },
  },
];

// Demonstrations teach a smaller problem; the challenge changes the scenario.
const LESSONS = {
  'rest-basics': {
    demo: 'جرّب نموذج قائمة الكتب: GET /books يعيد [] مع 200. POST /books بعنوان صالح يعيد المورد ومعرّفه مع 201؛ عنوان فارغ يعيد 400 ورسالة حقل. قارن الترويسات والجسم قبل كتابة مسارات المواعيد، ولا تنسخ أسماء موارد المثال إلى التحدي.',
    challenge: 'أضف مورداً مختلفاً هو غرف الاجتماعات: قائمة وغرفة جديدة. اختبر نوع المحتوى والمدخل الفارغ والمعرّف الفريد، ثم سلّم commit ثابتاً وشرح اختيار رموز HTTP.',
  },
  'booking-api': {
    demo: 'في مثال استعارة كتاب، ضع قيداً فريداً على (book_id, loan_date). ابدأ معاملتين تحاولان إدراج المفتاح نفسه؛ الأولى تنجح والثانية تنتهي بتعارض. قارن ذلك بفحص SELECT ثم INSERT دون قيد، واشرح لماذا لا يضمن الفحص سلامة التزامن.',
    challenge: 'استخدم مورد غرفة وموعداً مختلفاً، وأثبت باختبار تكامل متزامن أن سجلاً واحداً فقط يوجد بعد الطلبين. كرر الطلب بمفتاح منع تكرار واحد وبيّن الاستجابة المتوقعة.',
  },
  'auth-and-tests': {
    demo: 'تتبّع طلب حذف مهمة يملكها مستخدم أ: استخرج هوية أ من الجلسة الموثقة، وابحث عن المهمة بشرطي id وowner_id معاً. نفّذ الطلب بهوية ب إلى المعرف نفسه؛ يجب أن يفشل قبل الحذف، ولا يكفي إخفاء الزر في الواجهة.',
    challenge: 'احمِ إلغاء حجز غرفة باختبارات: الزائر مرفوض، المالك يستطيع الإلغاء، ومستخدم آخر لا يقرأ الحجز ولا يلغيه بتغيير المعرف. أثبت بقاء الصف بعد الطلب الممنوع وسلّم commit واختبارات قابلة للإعادة.',
  },
  containerize: {
    concept: 'الصورة تثبت اعتماديات التطبيق؛ بيانات القاعدة خارج دورة حياة الحاوية، والأسرار تأتي من البيئة ولا تدخل طبقات الصورة.',
    demo: 'شغّل مثال خدمة صغيرة تُرجع حالة الجاهزية دون قاعدة بيانات، ثم أضف قاعدة مؤقتة على شبكة محلية خاصة. أوقف الحاويتين وأعد التشغيل، وقارن السجلات قبل الجاهزية وبعدها. لا تفتح منفذ القاعدة للإنترنت ولا تستخدم أسراراً حقيقية.',
    practice: 'اكتب Dockerfile للخدمة وملف تشغيل للخدمة وقاعدة تدريب اصطناعية، مع فحص جاهزية وتعليمات تهيئة في README. نفّذ العمل على جهازك فقط ضمن حدود البديل المحلي المعلن.',
    challenge: 'اطلب من زميل أو بيئة نظيفة اتباع README وتشغيل نسخة من commit محدد. أرفق نتيجة فحص الجاهزية واختبار API وسجلاً خالياً من الأسرار، واشرح مكان حفظ البيانات وكيفية حذف بيئة التدريب.',
  },
  'sql-exploration': {
    demo: 'بيانات اصطناعية: region,month,amount = north,1,100؛ north,2,80؛ south,1,50؛ south,2,60. احسب SUM(amount) لكل region وmonth؛ يجب أن تحصل على أربع مجموعات، ثم انخفاض 20 للشمال وزيادة 10 للجنوب. افصل الإجمالي عن نسبة التغير، ولا تجمع النسب دون مقامها.',
    practice: 'أنشئ جدول التدريب في SQLite محلي أو Notebook. احفظ استعلام التجميع ونتيجته، ثم أضف صفاً مكرراً وناقش هل يمثل طلباً آخر أم خطأ بيانات قبل حذفه.',
    challenge: 'طبّق التجميع على ثلاث شرائح وثلاثة أشهر ببيانات اصطناعية مختلفة. أرفق الاستعلامات وجدول النتائج والتحقق اليدوي لشريحة واحدة، وميّز تراجع العدد عن تراجع إجمالي الإيراد.',
  },
  cleaning: {
    demo: 'صفوف تدريب: order_id,amount = A,100؛ A,100؛ B,فارغ؛ C,-10. احتفظ بالبيانات الخام، وسجّل قرار التعامل مع تكرار A ونقص B والقيمة السالبة C. لا تفترض أن السالب خطأ: قد يمثل مرتجعاً. قارن مجموع الإيراد وعدد الصفوف قبل التنظيف وبعده.',
    practice: 'في Colab أو Jupyter على جهازك، أنشئ Notebook بخلايا التحميل والفحص والتنظيف والتحقق. افصل جدول الخام عن الناتج وسجّل أسباب القرارات بدلاً من تغيير الملف الأصلي يدوياً.',
    challenge: 'أضف حالة نقص غير عشوائي لشهر كامل وقيم مرتجعات مشروعة، ثم قدّم قرارين بديلين للتنظيف وأثر كل منهما على الاستنتاج. سلّم Notebook من commit ثابت أو رابط إصدار ثابت مع تقرير الصفوف قبل وبعد.',
  },
  'insight-report': {
    concept: 'السؤال يحدد المقام والفترة والشريحة. الرسم يوضح مقارنة قابلة للإعادة، والاستنتاج يذكر عوامل الالتباس وحدود العينة ولا يحول الارتباط إلى سبب.',
    demo: 'في متجر اصطناعي انخفض عدد العملاء من 100 إلى 80، لكن متوسط قيمة الطلب ارتفع من 50 إلى 70. اعرض العدد ومتوسط الطلب والإيراد بشكل منفصل؛ لا تستنتج فشل الحملة من عدد العملاء وحده ولا تثبت سببية دون تجربة مناسبة.',
    practice: 'صمّم تقريراً مختصراً بسؤال واضح وثلاثة مؤشرات معرفة بمقاماتها ورسم مناسب، ثم توصية قابلة للاختبار وفق البيانات النظيفة التي أنجزتها في المرحلة السابقة.',
    challenge: 'أنشئ سيناريو نشاط مختلفاً لا بيانات المثال، وسلّم تقريراً يربط كل رقم باستعلام أو خلية. أضف حجماً للعينة وحدود البيانات وتفسيراً بديلاً وخطة تحقق للتوصية، دون استخدام بيانات أشخاص حقيقية.',
  },
};

export function tracks(skill) {
  return baseTracks(skill).map((track) => ({
    ...track,
    content: {
      ...track.content,
      milestones: track.content.milestones.map((milestone) => {
        const lesson = LESSONS[milestone.key];
        return {
          ...milestone,
          concept: milestone.concept ?? lesson.concept,
          demo: lesson.demo,
          practice: milestone.practice ?? lesson.practice,
          challenges: milestone.challenges.some((c) => !c.isBaseline)
            ? milestone.challenges
            : [...milestone.challenges, {
                key: `${milestone.key}-independent`,
                title: `تحدٍ مستقل: ${milestone.title}`,
                prompt: lesson.challenge,
                evidenceTypes: milestone.evidenceTypes,
                rubricKey: milestone.rubricKey,
                isBaseline: false,
              }],
        };
      }),
    },
  }));
}

export const PACKAGES = BASE_PACKAGES.map((pkg) => ({
  ...pkg,
  status: pkg.tier === 'ULTIMATE' ? 'DRAFT' : 'PUBLISHED',
  labPolicy: GUIDANCE_LAB_POLICY,
  content: {
    ...pkg.content,
    summary: `${pkg.content.summary} اللابات مساحة تحرير وتسليم بمراجعة المرشد؛ Backend على جهازك ودفاتر المكتبات العلمية في Colab/Jupyter، دون حوسبة مستضافة.`,
    entitlements: [...pkg.content.entitlements, { key: 'labs.workspace_access', value: 1 }],
  },
}));

export function createDemoPackageData(pkg, actorId, now = new Date()) {
  const content = guidancePackageVersionContentSchema.parse(pkg.content);
  if (pkg.status === 'PUBLISHED') {
    const unavailable = content.entitlements.filter((e) => !isEntitlementAvailable(e.key));
    if (!isGuidancePackageTierAvailable(pkg.tier) || unavailable.length) {
      throw new Error('لا تُنشر باقة تجريبية تعد بخدمات غير مفعلة.');
    }
  }
  return {
    slug: `${P}${pkg.slug}`,
    name: pkg.name,
    tier: pkg.tier,
    description: pkg.description,
    sortOrder: pkg.sortOrder,
    versions: {
      create: {
        version: 1,
        status: pkg.status,
        createdById: actorId,
        ...(pkg.status === 'PUBLISHED' ? { publishedAt: now, publishedById: actorId } : {}),
        ...content,
      },
    },
  };
}

// Per-student projects are assigned by the mentor after the normal project gate.
// These fixture starting points require owner review; never auto-assigned or sold content.
export const DEMO_PROJECT_TEMPLATES = {
  'demo-backend-web': {
    BASIC: {
      title: 'Sprint: API قائمة غرف وحجز واحد',
      brief: 'فريق صغير يحتاج قائمة غرف وإنشاء حجز بفترة محددة. ابنِ خدمة محلية على بيانات اصطناعية بنطاق مورد واحد، وتحقق من المدخلات ومنع الحجز المكرر. اشرح قرار HTTP وقيد القاعدة باختبار قابل للإعادة؛ لا نشر عام ولا بيانات إنتاج مطلوبة.',
      deliverables: 'رابط commit ثابت، README للتشغيل المحلي، مخطط بيانات صغير، واختبارات المدخلات والحجز المكرر وملف طلبات مثال. لا أسرار في المستودع.',
      rubricKey: 'code',
      evidenceTypes: ['GIT_COMMIT', 'ARCHITECTURE_DOC'],
    },
    PRO: {
      title: 'API حجز موارد بصلاحيات واختبارات تزامن',
      brief: 'صمّم خدمة حجز موارد لفريق متعدد المستخدمين ببيانات اصطناعية. يدير كل مستخدم حجوزاته فقط. وثّق الموارد والأخطاء وقاعدة منع التزامن، ثم أثبت باختبارات أن طلباً مكرراً لا ينشئ حجزاً ثانياً وأن مستخدماً آخر لا يقرأ أو يلغي حجز غيره. التنفيذ محلي؛ الحاويات اختيارية إن سمحت الخطة.',
      deliverables: 'commit ثابت للكود والاختبارات، تصميم API ومخطط القاعدة، README للتشغيل، تقرير طلبين متزامنين، وفحص صلاحيات وأسرار وسجلات. يناقش المرشد المبررات في المراجعة الختامية.',
      rubricKey: 'code',
      evidenceTypes: ['GIT_COMMIT', 'ARCHITECTURE_DOC', 'DEMO_RECORDING'],
    },
  },
  'demo-data-analysis': {
    BASIC: {
      title: 'Sprint: تحليل مبيعات شهري قابل للإعادة',
      brief: 'من بيانات متجر اصطناعية صغيرة، احسب المبيعات شهرياً وحدّد الشريحة التي تغيّر نشاطها. افصل الصفوف المكررة والمرتجعات والنقص مع سبب كل قرار، ثم قدم توصية محدودة بما تسمح به العينة. التنفيذ في Colab أو Jupyter؛ لا حاجة إلى بيانات شخصية أو GPU.',
      deliverables: 'Notebook يعمل من البداية، CSV اصطناعي، استعلامات أو خلايا محفوظة، جدول قبل وبعد التنظيف ورسم واحد وتوصية وحدود البيانات مع رابط نسخة ثابتة.',
      rubricKey: 'analysis',
      evidenceTypes: ['NOTEBOOK', 'DATASET'],
    },
    PRO: {
      title: 'تفسير تراجع نشاط شريحة دون ادعاء سببية',
      brief: 'حلّل ربعين من نشاط متجر اصطناعي واختبر فرضيات وصفية بديلة لتراجع شريحة. عرّف المقامات والفترات، ونظّف البيانات دون محو الخام، وأعد إنتاج النتائج من استعلامات وNotebook، ثم اقترح تجربة للتحقق من التوصية. يجب إبراز نقص تمثيل شهر أو شريحة بدلاً من إخفائه.',
      deliverables: 'Notebook وSQL وبيانات اصطناعية مع قاموس أعمدة، سجل تنظيف، رسوم ومقامات وعينة واضحة، تقرير توصية وحدود وتفسير بديل، وREADME لإعادة التشغيل من رابط نسخة ثابتة.',
      rubricKey: 'analysis',
      evidenceTypes: ['NOTEBOOK', 'DATASET', 'DASHBOARD'],
    },
  },
};

