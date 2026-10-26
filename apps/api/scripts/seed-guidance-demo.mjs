#!/usr/bin/env node
/**
 * بذرة تجريبية لكتالوج «إرشاد إترا»: مساران منشوران لتجربة المنتج.
 *
 *   DATABASE_URL='postgresql://…' node apps/api/scripts/seed-guidance-demo.mjs [--actor=<admin email>]
 *   DATABASE_URL='…' node apps/api/scripts/seed-guidance-demo.mjs --remove
 *
 * ⚠️ بيانات **تجربة** يستبدلها مالك المسار — لا محتوى معتمد. كل ما يُنشأ يحمل
 * البادئة `demo-` في الـslug، والحذف يستهدفها وحدها.
 *
 * المساران هما نطاق الـPilot المقترح في الوثيقة (§14): تطوير Backend للويب،
 * وتحليل البيانات بـPython وSQL. المحتوى يمرّ بمخطط `@etra/validators` نفسه
 * الذي يتحقق به الخادم، ويُنشر مباشرة لأنه تجريبي — ويُسجَّل ذلك في التدقيق
 * باسم الأدمن المنفّذ.
 *
 * يرفض العمل على قاعدة غير محلية ما لم يُمرَّر `--allow-remote` صراحةً.
 */

import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  guidancePackageVersionContentSchema,
  guidanceQuestionSchema,
  guidanceVersionContentSchema,
  isEntitlementAvailable,
} from '@etra/validators';
import { DEMO_QUESTIONS, DEMO_REQUIREMENTS } from './guidance-demo-questions.mjs';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('✖ DATABASE_URL مطلوب.');
  process.exit(1);
}
const host = new URL(connectionString).hostname;
if (!['localhost', '127.0.0.1', '::1'].includes(host) && !process.argv.includes('--allow-remote')) {
  console.error(`✖ القاعدة على ${host} ليست محلية. أضف --allow-remote إن كانت قاعدة اختبار فعلاً.`);
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const P = 'demo-';

// ─────────────────────────────── المهارات ───────────────────────────────

const SKILLS = [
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

function tracks(skill) {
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
                prompt: 'من جدول مبيعات مرفق، احسب إجمالي المبيعات لكل شهر وأبرز الشهر الأعلى، في Notebook يعمل من البداية.',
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
 * لا سعر نهائي. الاستحقاقات المفعّلة وحدها (AC-16): لا لابات ولا خدمات مهنية.
 */
const PACKAGES = [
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

async function seedPackages(actorId) {
  for (const pkg of PACKAGES) {
    const slug = `${P}${pkg.slug}`;
    if (await prisma.guidancePackage.findFirst({ where: { slug, archivedAt: null } })) {
      console.log(`• ${slug} موجودة — تُركت كما هي.`);
      continue;
    }
    const content = guidancePackageVersionContentSchema.parse(pkg.content);
    const off = content.entitlements.filter((e) => !isEntitlementAvailable(e.key));
    if (off.length > 0) throw new Error(`${slug}: مزايا غير مفعّلة ${off.map((e) => e.key).join('، ')}`);
    const now = new Date();
    await prisma.guidancePackage.create({
      data: {
        slug, name: pkg.name, tier: pkg.tier, description: pkg.description, sortOrder: pkg.sortOrder,
        versions: {
          create: {
            version: 1, status: 'PUBLISHED', publishedAt: now, createdById: actorId, publishedById: actorId,
            ...content,
          },
        },
      },
    });
    console.log(`✔ ${slug} — منشورة (${content.price} ﷼، ${content.durationWeeks} أسابيع).`);
  }
}

async function removeEnrollments() {
  // اشتراكات التجربة على المسارات أو الباقات التجريبية (قاعدة محلية) — تُحذف قبلها
  // لأن مفاتيحها Restrict. الدفعات نفسها تبقى في payments.
  const where = { OR: [{ track: { slug: { startsWith: P } } }, { package: { slug: { startsWith: P } } }] };
  const ids = (await prisma.guidanceEnrollment.findMany({ where, select: { id: true } })).map((e) => e.id);
  await prisma.$transaction([
    prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: { in: ids }, reservationId: { not: null } } }),
    prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: { in: ids } } }),
    prisma.guidanceEntitlementBalance.deleteMany({ where: { enrollmentId: { in: ids } } }),
    prisma.guidanceEnrollmentPayment.deleteMany({ where: { enrollmentId: { in: ids } } }),
    prisma.guidanceEnrollment.deleteMany({ where: { id: { in: ids } } }),
    prisma.guidanceWaitlistEntry.deleteMany({ where: { OR: [{ track: { slug: { startsWith: P } } }, { package: { slug: { startsWith: P } } }] } }),
  ]);
  const pkgIds = (await prisma.guidancePackage.findMany({ where: { slug: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  await prisma.$transaction([
    prisma.guidancePackageVersion.deleteMany({ where: { packageId: { in: pkgIds } } }),
    prisma.guidancePackage.deleteMany({ where: { id: { in: pkgIds } } }),
  ]);
  return { enrollments: ids.length, packages: pkgIds.length };
}

async function remove() {
  const removedSales = await removeEnrollments();
  const demoTracks = await prisma.guidanceTrack.findMany({
    where: { slug: { startsWith: P } },
    select: { id: true, versions: { select: { id: true } } },
  });
  const versionIds = demoTracks.flatMap((t) => t.versions.map((v) => v.id));
  const trackIds = demoTracks.map((t) => t.id);
  const skillIds = (
    await prisma.guidanceSkill.findMany({ where: { slug: { startsWith: P } }, select: { id: true } })
  ).map((s) => s.id);
  const questionIds = (
    await prisma.guidanceQuestion.findMany({ where: { variantGroup: { startsWith: P } }, select: { id: true } })
  ).map((q) => q.id);
  // محاولات التقييم على المسارات التجريبية بيانات تجربة هي الأخرى (قاعدة محلية) — تُحذف
  // قبل الإصدارات والأسئلة التي تشير إليها (المفاتيح الأجنبية Restrict).
  const attempts = await prisma.guidanceAssessmentAttempt.deleteMany({
    where: { OR: [{ trackVersionId: { in: versionIds } }, { answers: { some: { questionId: { in: questionIds } } } }] },
  });
  await prisma.$transaction([
    prisma.guidanceQuestion.deleteMany({ where: { id: { in: questionIds } } }),
    prisma.guidanceTrackVersion.deleteMany({ where: { id: { in: versionIds } } }),
    prisma.guidanceTrack.deleteMany({ where: { id: { in: trackIds } } }),
    prisma.guidanceSkill.deleteMany({ where: { id: { in: skillIds } } }),
    prisma.guidanceAudit.deleteMany({
      where: { entityId: { in: [...versionIds, ...trackIds, ...skillIds, ...questionIds] } },
    }),
  ]);
  console.log(`✔ حُذفت ${removedSales.packages} باقة و${removedSales.enrollments} اشتراك تجريبي.`);
  console.log(`✔ حُذف ${trackIds.length} مسار و${skillIds.length} مهارة و${questionIds.length} سؤال و${attempts.count} محاولة تجريبية.`);
}

/** المسارات المبذورة قبل حقل المتطلبات: تُكمَّل متطلباتها إن كانت فارغة. */
async function seedRequirements() {
  for (const [slug, requirements] of Object.entries(DEMO_REQUIREMENTS)) {
    const updated = await prisma.guidanceTrackVersion.updateMany({
      where: { track: { slug }, status: 'PUBLISHED', requirements: { isEmpty: true } },
      data: { requirements },
    });
    if (updated.count > 0) console.log(`• ${slug}: أُضيفت متطلبات البدء.`);
  }
}

/** بنك الأسئلة التجريبي — يُتحقَّق من كل سؤال بمخطط الخادم، ويُتخطّى الموجود. */
async function seedQuestions(skill, actorId) {
  let created = 0;
  for (const raw of DEMO_QUESTIONS) {
    const exists = await prisma.guidanceQuestion.findFirst({
      where: { variantGroup: raw.variantGroup, prompt: raw.prompt },
      select: { id: true },
    });
    if (exists) continue;
    const { skill: skillSlug, ...rest } = raw;
    const input = guidanceQuestionSchema.parse(skillSlug ? { ...rest, skillId: skill(skillSlug) } : rest);
    const question = await prisma.guidanceQuestion.create({
      data: {
        kind: input.kind,
        skillId: input.kind === 'EXPLORATION' ? null : input.skillId,
        difficulty: input.kind === 'EXPLORATION' ? null : input.difficulty,
        variantGroup: input.variantGroup,
        prompt: input.prompt,
        options: input.options,
      },
    });
    await prisma.guidanceAudit.create({
      data: { actorId, action: 'assessment.seed.demo', entityType: 'question', entityId: question.id },
    });
    created += 1;
  }
  console.log(`✔ بنك الأسئلة: ${created} سؤال جديد (${DEMO_QUESTIONS.length} في البذرة).`);
}

async function seed() {
  const actorArg = process.argv.find((a) => a.startsWith('--actor='))?.slice('--actor='.length);
  const actor = await prisma.user.findFirst({
    where: actorArg ? { email: actorArg, role: 'ADMIN' } : { role: 'ADMIN', deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, email: true },
  });
  if (!actor) {
    console.error('✖ لا أدمن في القاعدة — سجلّ التدقيق يحتاج فاعلاً. أنشئ أدمن أو مرّر --actor=<email>.');
    process.exit(1);
  }

  const skillId = new Map();
  for (const [slug, name, description] of SKILLS) {
    const full = `${P}${slug}`;
    const existing = await prisma.guidanceSkill.findFirst({ where: { slug: full, deletedAt: null } });
    const row = existing ?? (await prisma.guidanceSkill.create({ data: { slug: full, name, description } }));
    skillId.set(slug, row.id);
  }
  const skill = (slug) => {
    const id = skillId.get(slug);
    if (!id) throw new Error(`مهارة غير معرّفة: ${slug}`);
    return id;
  };

  for (const track of tracks(skill)) {
    if (await prisma.guidanceTrack.findFirst({ where: { slug: track.slug, deletedAt: null } })) {
      console.log(`• ${track.slug} موجود — تُرك كما هو (استعمل --remove ثم أعد البذر).`);
      continue;
    }
    const content = guidanceVersionContentSchema.parse(track.content);
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      const created = await tx.guidanceTrack.create({
        data: { slug: track.slug, title: track.title, family: track.family, summary: track.summary },
      });
      const version = await tx.guidanceTrackVersion.create({
        data: {
          trackId: created.id,
          version: 1,
          status: 'PUBLISHED',
          changeNote: content.changeNote,
          requirements: content.requirements,
          createdById: actor.id,
          submittedAt: now,
          approvedById: actor.id,
          approvedAt: now,
          publishedAt: now,
        },
      });
      const levelIds = new Map();
      for (const [position, level] of content.levels.entries()) {
        const row = await tx.guidanceTrackLevel.create({
          data: { versionId: version.id, key: level.key, title: level.title, description: level.description, position },
        });
        levelIds.set(level.key, row.id);
      }
      await tx.guidanceTrackSkill.createMany({
        data: content.skills.map((s, position) => ({
          versionId: version.id,
          skillId: s.skillId,
          levelId: s.levelKey ? levelIds.get(s.levelKey) : null,
          targetLevel: s.targetLevel,
          position,
        })),
      });
      await tx.guidanceSkillPrerequisite.createMany({
        data: content.prerequisites.map((p) => ({ versionId: version.id, ...p })),
      });
      const rubricIds = new Map();
      for (const rubric of content.rubrics) {
        const row = await tx.guidanceRubric.create({
          data: {
            versionId: version.id,
            key: rubric.key,
            title: rubric.title,
            passingScore: rubric.passingScore,
            criteria: { create: rubric.criteria.map((c, position) => ({ ...c, position })) },
          },
        });
        rubricIds.set(rubric.key, row.id);
      }
      for (const [position, m] of content.milestones.entries()) {
        await tx.guidanceMilestone.create({
          data: {
            versionId: version.id,
            key: m.key,
            position,
            levelId: m.levelKey ? levelIds.get(m.levelKey) : null,
            title: m.title,
            problem: m.problem,
            expectedOutput: m.expectedOutput,
            concept: m.concept,
            demo: m.demo,
            practice: m.practice,
            acceptanceCriteria: m.acceptanceCriteria,
            mentorInsight: m.mentorInsight,
            estimatedHours: m.estimatedHours,
            evidenceTypes: m.evidenceTypes,
            rubricId: m.rubricKey ? rubricIds.get(m.rubricKey) : null,
            isRequired: m.isRequired,
            resources: m.resources,
            skills: { create: m.skillIds.map((id) => ({ skillId: id })) },
            challenges: {
              create: m.challenges.map((c, i) => ({
                key: c.key,
                position: i,
                title: c.title,
                prompt: c.prompt,
                evidenceTypes: c.evidenceTypes,
                rubricId: c.rubricKey ? rubricIds.get(c.rubricKey) : null,
                isBaseline: c.isBaseline,
              })),
            },
          },
        });
      }
      await tx.guidanceAudit.create({
        data: {
          actorId: actor.id,
          action: 'catalog.seed.demo',
          entityType: 'track_version',
          entityId: version.id,
          reason: 'بذرة تجريبية (seed-guidance-demo.mjs)',
          metadata: { slug: track.slug },
        },
      });
    });
    console.log(`✔ ${track.slug} — منشور (الإصدار ١، ${content.milestones.length} مراحل).`);
  }
  await seedRequirements();
  await seedQuestions(skill, actor.id);
  await seedPackages(actor.id);
  console.log(`الفاعل في التدقيق: ${actor.email}`);
}

(process.argv.includes('--remove') ? remove() : seed())
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
