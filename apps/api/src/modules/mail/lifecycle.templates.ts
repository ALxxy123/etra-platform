import type { MailMessage } from './mail.service';
import {
  button,
  escapeHtml,
  layout,
  note,
  riyadhDateTime,
  row,
  siteLink,
} from './mail.templates';

/*
 * مساعدان عامّان سكنا هنا قبل أن تحتاجهما قوالب أخرى، فانتقلا إلى
 * `mail.templates.ts`. يُعاد تصديرهما من هنا كي تبقى مواضع الاستيراد القائمة
 * عاملة — ولا نسخة ثانية منهما.
 */
export { riyadhDateTime, siteLink };

/**
 * قوالب رسائل رحلة المتعلّم.
 *
 * كل رسالة: عنوان يقول ما حدث، ونصّ قصير، وحقائق محددة (تاريخ بتوقيت
 * الرياض، مبلغ، مهمة)، وزرّ **واحد** للخطوة التالية، ونسخة نصية كاملة لمن
 * لا يعرض عميله HTML أو يعطّل الصور.
 *
 * - البيانات كلها نصوص تُهرَّب قبل العرض؛ لا يدخل القالبَ HTML حرّ.
 * - روابط الإجراءات داخل المنصة وحدها — تمرّ بصلاحيات الحساب، فلا يحمل
 *   البريد رابط فيديو أو ملفاً يبقى صالحاً بعد انتهاء الوصول.
 * - لا ادعاء لم يثبته الخادم: «لم يُسجَّل حضورك» لا «لم تحضر».
 */
export const LIFECYCLE_TEMPLATE_KINDS = [
  'welcome',
  'seat_gift',
  'no_start',
  'inactive_5',
  'inactive_10',
  'weekly_digest',
  'assignment_due',
  'assignment_overdue',
  'assignment_returned',
  'session_reminder',
  'session_replay',
  'session_updated',
  'expiry_14',
  'expiry_7',
  'expiry_1',
  'expired',
  'support_update',
  'payment_refunded',
  'mentor_digest',
  'admin_alert',
  'guidance_update',
  'guidance_nudge',
] as const;

export type LifecycleTemplateKind = (typeof LIFECYCLE_TEMPLATE_KINDS)[number];

export type LifecycleTemplateData = Record<string, unknown> & {
  /** رابط إلغاء هذه الفئة من الرسائل الاختيارية — يغيب عن رسائل الخدمة */
  unsubscribeUrl?: string;
};

type Fact = [label: string, value: string, ltr?: boolean];

type Copy = {
  subject: string;
  title: string;
  intro: string;
  facts: Fact[];
  /** قائمة نقاط إضافية (معسكرات الملخص، ما بقي متاحاً…) */
  bullets?: string[];
  /** تنبيه بخلفية خفيفة تحت الحقائق */
  notice?: string;
  label: string;
  path: string;
  /** سبب وصول الرسالة — يظهر في تذييل الرسائل الاختيارية */
  reason?: string;
};

const MAX_TEXT = 300;

/** وجهة بريد الإرشاد: داخل صفحات الإرشاد وحدها — وإلا فبطاقة «إرشادي». */
function guidancePath(data: Record<string, unknown>): string {
  const path = typeof data.path === 'string' ? data.path : '';
  // A lab review opens one owned attempt. No arbitrary query strings or external return URLs.
  if (/^\/student\/guidance\/labs\?attemptId=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(path)) return path;
  return /^\/(student\/guidance|guidance)(\/[A-Za-z0-9-]+)*$/.test(path) ? path : '/student/guidance';
}

function text(data: Record<string, unknown>, key: string, fallback = ''): string {
  const value = data[key];
  return typeof value === 'string' && value.trim()
    ? value.trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT)
    : fallback;
}

/** أرقام عربية مشرقية كالتواريخ — لا «45٪» بجانب «١٩ سبتمبر». */
function arabicNumber(value: number): string {
  return Math.round(value).toLocaleString('ar-SA');
}

function num(data: Record<string, unknown>, key: string): number | null {
  const value = data[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function riyadhFact(label: string, value: unknown): Fact[] {
  const formatted = riyadhDateTime(value);
  return formatted ? [[label, `${formatted} بتوقيت الرياض`]] : [];
}

function money(data: Record<string, unknown>): string | null {
  const amount = num(data, 'amount');
  if (amount === null) return null;
  return `${amount.toFixed(2)} ${text(data, 'currency', 'SAR')}`;
}

type DigestCamp = { title: string; progressPercent: number; expiresAt?: string | null };

function digestCamps(data: Record<string, unknown>): DigestCamp[] {
  if (!Array.isArray(data.camps)) return [];
  return data.camps
    .filter(
      (camp): camp is DigestCamp =>
        !!camp &&
        typeof camp === 'object' &&
        typeof (camp as DigestCamp).title === 'string' &&
        typeof (camp as DigestCamp).progressPercent === 'number',
    )
    .slice(0, 6);
}

function copyFor(kind: LifecycleTemplateKind, data: Record<string, unknown>): Copy {
  const course = text(data, 'courseTitle', 'معسكرك');
  const courseFact: Fact[] = text(data, 'courseTitle') ? [['المعسكر', course]] : [];
  const expiry = riyadhFact('نهاية الوصول', data.expiresAt);
  const campPath = text(data, 'courseId')
    ? `/student/bootcamps/${text(data, 'courseId')}`
    : '/student/bootcamps';
  const assignment = text(data, 'assignmentTitle', 'المهمة');
  const assignmentPath = text(data, 'assignmentId')
    ? `/student/assignments/${text(data, 'assignmentId')}`
    : '/student/assignments';
  const session = text(data, 'sessionTitle', 'جلستك');
  const sessionPath = text(data, 'sessionId')
    ? `/student/sessions/${text(data, 'sessionId')}`
    : '/student/live-sessions';
  const nextLesson = text(data, 'nextLessonTitle');
  const learnPath = text(data, 'nextLessonPath') || campPath;
  const progress = num(data, 'progressPercent');
  const progressFact: Fact[] =
    progress === null ? [] : [['تقدّمك', `${arabicNumber(progress)}٪`]];
  const optionalReason = `تصلك لأنك مشترك في «${course}» وفعّلت هذا النوع من الرسائل.`;

  switch (kind) {
    case 'seat_gift':
      return {
        subject: 'وصلتك هدية',
        title: 'أهداك أحدهم مقعدًا في معسكر من إترا',
        intro: `أهدى لك ${text(data, 'senderName', 'صديق')} مقعدًا في «${course}». أضفنا المعسكر إلى حسابك، وتقدر تفتحه بالبريد الذي استلمت عليه الهدية.`,
        facts: [...courseFact, ...riyadhFact('بداية الوصول', data.accessStartsAt)],
        notice: text(data, 'giftMessage') ? `رسالة من المُهدي — ${text(data, 'giftMessage')}` : undefined,
        label: 'افتح هديتك',
        path: campPath,
      };
    case 'welcome': {
      const live = text(data, 'deliveryMode') !== 'RECORDED';
      return {
        subject: `أهلاً بك في ${course}`,
        title: 'تم تفعيل تسجيلك',
        intro: live
          ? 'اكتمل تسجيلك في المعسكر. تظهر لك جلساته ومهامه داخل حسابك، وتبدأ مدة وصولك من بداية المعسكر أو من تفعيل تسجيلك، أيهما أحدث.'
          : 'اكتمل تسجيلك في المعسكر، ومحتواه متاح لك الآن من حسابك. ابدأ بالدرس الأول حين يناسبك.',
        facts: [
          ...courseFact,
          ...riyadhFact('بداية الوصول', data.accessStartsAt),
          ...expiry,
          ['مدة الوصول', 'شهران تقويميان'],
        ],
        notice:
          'يبقى حسابك وفواتيرك وشهاداتك متاحة بعد نهاية المدة. عدم الاستخدام لا يوقف احتساب المدة.',
        label: 'افتح معسكرك',
        path: campPath,
      };
    }
    case 'no_start':
      return {
        subject: `خطوتك الأولى في ${course}`,
        title: 'محتوى معسكرك بانتظارك',
        intro: nextLesson
          ? `محتوى المعسكر متاح لك، ولم يُسجَّل لك نشاط تعلّم بعد. يمكنك البدء من «${nextLesson}» — خطوة واحدة اليوم تكفي لتبدأ.`
          : 'محتوى المعسكر متاح لك، ولم يُسجَّل لك نشاط تعلّم بعد. خطوة واحدة اليوم تكفي لتبدأ.',
        facts: [...courseFact, ...expiry],
        label: 'ابدأ التعلّم',
        path: learnPath,
        reason: optionalReason,
      };
    case 'inactive_5':
      return {
        subject: `خطوتك التالية في ${course}`,
        title: 'تابع من حيث توقفت',
        intro: nextLesson
          ? `لم يُسجَّل نشاط تعلّم جديد في معسكرك خلال الأيام الماضية. يمكنك متابعة تعلّمك من «${nextLesson}».`
          : 'لم يُسجَّل نشاط تعلّم جديد في معسكرك خلال الأيام الماضية. يمكنك العودة إلى خطوتك التالية من صفحة المعسكر.',
        facts: [...courseFact, ...progressFact, ...expiry],
        label: 'تابع التعلّم',
        path: learnPath,
        reason: optionalReason,
      };
    case 'inactive_10':
      return {
        subject: `هل تحتاج مساعدة في ${course}؟`,
        title: 'نحن هنا إن احتجت مساعدة',
        intro:
          'قد تعترضك صعوبة في المحتوى أو ينشغل وقتك. أخبرنا بما تحتاجه عبر تذكرة دعم من حسابك، وسنساعدك على متابعة رحلتك. لن نرسل لك تذكيراً آخر بالمتابعة حتى تعود للتعلّم.',
        facts: [...courseFact, ...progressFact, ...expiry],
        label: 'اطلب مساعدة',
        path: '/student/support',
        reason: optionalReason,
      };
    case 'weekly_digest': {
      const camps = digestCamps(data);
      return {
        subject: 'ملخص أسبوعك في إترا',
        title: 'ملخص أسبوعك',
        intro: 'هذه نظرة مجمّعة على معسكراتك النشطة. اختر خطوة واحدة مناسبة لوقتك هذا الأسبوع.',
        facts: [],
        bullets: camps.map((camp) => {
          const until = riyadhDateTime(camp.expiresAt);
          return `${camp.title} — تقدّمك ${arabicNumber(camp.progressPercent)}٪${until ? ` · الوصول حتى ${until}` : ''}`;
        }),
        label: 'تابع رحلتك',
        path: '/student',
        reason: 'تصلك لأنك فعّلت رسائل المتابعة والملخص الأسبوعي.',
      };
    }
    case 'assignment_due':
      return {
        subject: `موعد تسليم «${assignment}» قريب`,
        title: 'مهمة يقترب موعد تسليمها',
        intro: 'لم يُسجَّل لهذه المهمة تسليم بعد. راجع المتطلبات وسلّمها قبل الموعد.',
        facts: [['المهمة', assignment], ...courseFact, ...riyadhFact('موعد التسليم', data.dueAt)],
        label: 'افتح المهمة',
        path: assignmentPath,
        reason: optionalReason,
      };
    case 'assignment_overdue':
      return {
        subject: `ما زالت «${assignment}» بانتظارك`,
        title: 'مهمة مطلوبة لم تُسلَّم',
        intro:
          'مضى موعد هذه المهمة المطلوبة ولم يُسجَّل لها تسليم. راجع حالتها في حسابك، أو اطلب مساعدة إن احتجت.',
        facts: [['المهمة', assignment], ...courseFact, ...riyadhFact('كان موعد التسليم', data.dueAt)],
        label: 'راجع المهمة',
        path: assignmentPath,
        reason: optionalReason,
      };
    case 'assignment_returned':
      return {
        subject: `ملاحظات جديدة على «${assignment}»`,
        title: 'أعاد المرشد مهمتك للتعديل',
        intro: 'راجع المرشد تسليمك وطلب تعديلاً. تجد ملاحظاته داخل حسابك؛ اقرأها ثم أرسل نسختك المحدّثة.',
        facts: [['المهمة', assignment], ...courseFact],
        label: 'اقرأ الملاحظات',
        path: assignmentPath,
      };
    case 'session_reminder':
      return {
        subject: `تذكير: ${session}`,
        title: 'جلستك قادمة',
        intro:
          'جهّز أسئلتك وراجع ما سبق. يظهر رابط الدخول داخل المنصة عند فتح نافذة الانضمام قبيل الجلسة.',
        facts: [['الجلسة', session], ...courseFact, ...riyadhFact('الموعد', data.startAt)],
        label: 'تفاصيل الجلسة',
        path: sessionPath,
        reason: optionalReason,
      };
    case 'session_replay':
      return {
        subject: `تسجيل «${session}» متاح`,
        title: 'تسجيل الجلسة متاح للمراجعة',
        intro:
          'لم يُسجَّل حضورك في هذه الجلسة، وأصبح تسجيلها متاحاً لك داخل المنصة طوال مدة وصولك إلى المعسكر.',
        facts: [['الجلسة', session], ...courseFact, ...expiry],
        label: 'افتح التسجيل',
        path: sessionPath,
        reason: optionalReason,
      };
    case 'session_updated': {
      const cancelled = text(data, 'change') === 'cancelled';
      return {
        subject: cancelled ? `أُلغيت جلسة «${session}»` : `موعد جديد لجلسة «${session}»`,
        title: cancelled ? 'أُلغيت الجلسة' : 'تغيّر موعد جلستك',
        intro: cancelled
          ? 'أُلغيت هذه الجلسة. تجد في حسابك جدول المعسكر المحدّث وأي جلسة تعويض تُضاف له.'
          : 'غيّر المرشد موعد الجلسة. الموعد الجديد أدناه، والتفاصيل كاملة في حسابك.',
        facts: [
          ['الجلسة', session],
          ...courseFact,
          ...riyadhFact(cancelled ? 'الموعد الملغى' : 'الموعد الجديد', data.startAt),
        ],
        label: cancelled ? 'افتح جدول المعسكر' : 'تفاصيل الجلسة',
        path: cancelled ? campPath : sessionPath,
      };
    }
    case 'expiry_14':
      return {
        subject: `بقي أسبوعان على نهاية وصولك إلى ${course}`,
        title: 'اقترب موعد نهاية الوصول',
        intro: 'بقي نحو أسبوعين على نهاية مدة وصولك. راجع ما تبقى من الدروس والمهام، وضع خطة تناسب الوقت المتاح.',
        facts: [...courseFact, ...progressFact, ...expiry],
        label: 'راجع ما تبقى',
        path: campPath,
      };
    case 'expiry_7':
      return {
        subject: `أسبوع أخير للوصول إلى ${course}`,
        title: 'أسبوع على نهاية الوصول',
        intro: 'بقي أسبوع على نهاية مدة وصولك. هذا وقت مناسب لإكمال الدروس المتبقية وتسليم المهام المطلوبة.',
        facts: [...courseFact, ...progressFact, ...expiry],
        label: 'تابع معسكرك',
        path: campPath,
      };
    case 'expiry_1':
      return {
        subject: `ينتهي وصولك إلى ${course} خلال يوم`,
        title: 'تذكير أخير بنهاية الوصول',
        intro: 'ينتهي وصولك إلى محتوى المعسكر في الموعد أدناه. بعده يتوقف المحتوى والخدمات التعليمية لهذا التسجيل.',
        facts: [...courseFact, ...progressFact, ...expiry],
        label: 'افتح معسكرك',
        path: campPath,
      };
    case 'expired':
      return {
        subject: `انتهت مدة وصولك إلى ${course}`,
        title: 'انتهت مدة الوصول',
        intro: 'انتهت مدة وصولك إلى محتوى هذا المعسكر وخدماته التعليمية. شكراً لتعلّمك مع إترا.',
        facts: [...courseFact, ...riyadhFact('انتهى الوصول', data.expiresAt)],
        bullets: [
          'حسابك وفواتيرك متاحة كما هي.',
          'الشهادات التي صدرت لك تبقى قابلة للتحميل والتحقق.',
          'سجل تقدّمك محفوظ، والدعم متاح لأي استفسار.',
        ],
        label: 'افتح حسابك',
        path: '/student/bootcamps',
      };
    case 'support_update':
      return {
        subject: 'ردّ جديد على تذكرتك في إترا',
        title: 'وصلك ردّ من فريق الدعم',
        intro: 'أضاف فريق الدعم ردّاً على تذكرتك. نص الردّ محفوظ داخل حسابك؛ افتح التذكرة للاطلاع والمتابعة.',
        facts: text(data, 'ticketSubject') ? [['التذكرة', text(data, 'ticketSubject')]] : [],
        label: 'افتح التذكرة',
        path: text(data, 'supportPath') || '/student/support',
      };
    case 'payment_refunded': {
      const amount = money(data);
      return {
        subject: 'تم استرداد دفعتك في إترا',
        title: 'اكتمل الاسترداد',
        intro:
          'نفّذنا استرداد المبلغ أدناه، وأُوقف الوصول المرتبط بهذه العملية. قد يستغرق ظهور المبلغ في حسابك البنكي بضعة أيام عمل حسب البنك.',
        facts: [
          ...(text(data, 'description') ? ([['العملية', text(data, 'description')]] as Fact[]) : []),
          ...(amount ? ([['المبلغ المسترد', amount, true]] as Fact[]) : []),
          ...(text(data, 'paymentId') ? ([['رقم العملية', text(data, 'paymentId'), true]] as Fact[]) : []),
        ],
        label: 'راجع فواتيرك',
        path: '/student/invoices',
      };
    }
    case 'mentor_digest': {
      const pending = num(data, 'pendingReviews') ?? 0;
      const idle = num(data, 'inactiveStudents') ?? 0;
      const active = num(data, 'activeStudents') ?? 0;
      return {
        subject: 'ملخص أسبوعك في إترا — للمرشد',
        title: 'ملخص المتابعة الأسبوعي',
        intro: 'نظرة سريعة على ما يحتاج تدخّلك هذا الأسبوع.',
        facts: [
          ['تسليمات بانتظار مراجعتك', arabicNumber(pending)],
          ['طلاب بلا نشاط تعلّم منذ ٧ أيام', arabicNumber(idle)],
          ['طلابك النشطون', arabicNumber(active)],
        ],
        notice: idle
          ? 'رسالة قصيرة منك لطالب متوقف تصنع فرقاً أكبر من أي تذكير آلي.'
          : undefined,
        label: pending ? 'راجع التسليمات' : 'افتح لوحة الطلاب',
        path: pending ? '/mentor/assignments' : '/mentor/students',
      };
    }
    case 'admin_alert':
      return {
        subject: 'إترا — حالات تشغيلية تحتاج مراجعة',
        title: 'متابعة تشغيلية مطلوبة',
        intro: 'رصد النظام خلال آخر ٢٤ ساعة حالات لا تُعالَج آلياً. افتح السجل لمعرفة التفاصيل والإجراء.',
        facts: [
          ['رسائل فشل إرسالها', arabicNumber(num(data, 'failed') ?? 0)],
          ['رسائل نتيجتها ملتبسة', arabicNumber(num(data, 'uncertain') ?? 0)],
          ['مقاعد ممنوحة لم تكتمل مزامنتها', arabicNumber(num(data, 'grantsPending') ?? 0)],
        ],
        notice: 'الرسالة الملتبسة قد تكون وصلت فعلاً — راجع سجل المزوّد قبل أي إعادة إرسال يدوية.',
        label: 'افتح سجل الرسائل',
        path: '/admin/lifecycle',
      };
    // العنوان والنص هما إشعار الطالب داخل المنصة كما كُتب — لا صياغة ثانية تخالفه.
    case 'guidance_update':
    case 'guidance_nudge': {
      const title = text(data, 'title', 'تحديث في إرشادك');
      return {
        // القالب يذيّل الموضوع باسم المنصة.
        subject: `إرشادك — ${title}`,
        title,
        intro: text(data, 'message', 'افتح «إرشادي» لترى خطوتك التالية.'),
        facts: [],
        label: 'افتح إرشادي',
        path: guidancePath(data),
        reason: kind === 'guidance_nudge' ? 'تصلك لأنك مشترك في إرشاد إترا وفعّلت رسائل المتابعة.' : undefined,
      };
    }
  }
}

export function isLifecycleTemplateKind(kind: string): kind is LifecycleTemplateKind {
  return (LIFECYCLE_TEMPLATE_KINDS as readonly string[]).includes(kind);
}

/**
 * يبني رسالة رحلة جاهزة للإرسال. يرمي لنوع غير معروف بدل إرسال محتوى خاطئ.
 */
export function lifecycleEmail(
  kind: string,
  data: LifecycleTemplateData,
): Omit<MailMessage, 'to'> {
  if (!isLifecycleTemplateKind(kind)) throw new Error(`Unknown lifecycle email kind: ${kind}`);
  const copy = copyFor(kind, data);
  const name = text(data, 'name');
  const action = siteLink(text(data, 'actionUrl') || undefined, copy.path);
  const support = siteLink(undefined, '/student/support');
  const preferences = siteLink(undefined, '/student/email-preferences');
  const unsubscribe = data.unsubscribeUrl
    ? siteLink(String(data.unsubscribeUrl), '/student/email-preferences')
    : null;
  const greeting = name ? `أهلاً ${name}،` : 'أهلاً بك،';
  const giftCard = kind === 'seat_gift'
    ? `<img src="${escapeHtml(siteLink(undefined, '/editorial/seat-gift-etra.jpg'))}" alt="أهديتك مقعدًا في معسكر من إترا" width="520" style="display:block;width:100%;max-width:520px;height:auto;border-radius:12px;margin:16px 0">`
    : '';

  const facts = copy.facts.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0;border-collapse:collapse">
         ${copy.facts.map(([label, value, ltr]) => row(label, value, ltr)).join('')}
       </table>`
    : '';
  const bullets = copy.bullets?.length
    ? `<ul style="margin:18px 0 0;padding:0 20px 0 0;font-size:14px;line-height:2">
         ${copy.bullets.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
       </ul>`
    : '';
  const footer = unsubscribe
    ? `<p style="margin:22px 0 0;font-size:12px;line-height:1.9;color:#6b7280">
         ${escapeHtml(copy.reason ?? '')}<br />
         <a href="${escapeHtml(preferences)}" style="color:#5234b7">تفضيلات البريد</a>
         &nbsp;·&nbsp;
         <a href="${escapeHtml(unsubscribe)}" style="color:#5234b7">إيقاف هذا النوع من الرسائل</a>
       </p>`
    : '';

  const html = layout(
    copy.title,
    `${giftCard}<p style="margin:0 0 6px">${escapeHtml(greeting)}</p>
     <p style="margin:0;color:#6b7280">${escapeHtml(copy.intro)}</p>
     ${facts}
     ${bullets}
     ${copy.notice ? note(escapeHtml(copy.notice)) : ''}
     ${button(action, copy.label)}
     <p style="margin:0;font-size:13px;color:#6b7280">
       تحتاج مساعدة؟ <a href="${escapeHtml(support)}" style="color:#5234b7">افتح تذكرة دعم من حسابك</a>.
     </p>
     ${footer}`,
    copy.intro,
  );

  const lines = [
    greeting,
    copy.intro,
    ...copy.facts.map(([label, value]) => `${label}: ${value}`),
    ...(copy.bullets ?? []).map((item) => `- ${item}`),
    ...(copy.notice ? [copy.notice] : []),
    `${copy.label}: ${action}`,
    `الدعم: ${support}`,
    ...(unsubscribe
      ? [copy.reason ?? '', `تفضيلات البريد: ${preferences}`, `إيقاف هذا النوع: ${unsubscribe}`]
      : []),
  ].filter(Boolean);

  return {
    subject: `${copy.subject} | إترا`.replace(/[\r\n]+/g, ' ').slice(0, 200),
    html,
    text: lines.join('\n\n'),
  };
}
