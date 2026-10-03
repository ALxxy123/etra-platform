import type { GuidanceEnrollmentStatus, GuidanceMilestoneStatus, GuidancePlanStatus, GuidanceProjectStatus } from '@etra/validators';

/**
 * «الإجراء التالي» للطالب وطابور إجراءات المرشد (§34) — دوال نقيّة.
 *
 * لوحة الطالب تجيب عن سؤال واحد: ماذا أفعل الآن؟ فإن لم يكن عليه شيء قالت من ينتظر
 * ولماذا (سبب القفل أو الانتظار وخطوة الحل)، بلا بحث بين صفحات متفرقة.
 */

export type StudentPage = 'sessions' | 'plan' | 'milestone' | 'milestones' | 'project' | 'report' | 'plans' | 'inquiries';

export interface NextAction {
  /** ACT: على الطالب خطوة · WAIT: ينتظر طرفاً آخر · DONE: لا شيء بعد. */
  kind: 'ACT' | 'WAIT' | 'DONE';
  title: string;
  detail: string;
  page: StudentPage;
  milestoneId?: string;
  inquiryId?: string;
}

export interface StudentFacts {
  status: GuidanceEnrollmentStatus;
  hasMentor: boolean;
  /** جلسة محجوزة قادمة. */
  bookedSession: { purpose: string } | null;
  diagnosisDone: boolean;
  baseline: { exists: boolean; submitted: boolean; assessed: boolean };
  plans: GuidancePlanStatus[];
  /** مراحل الخطة المعتمدة بترتيبها. */
  milestones: { milestoneId: string; title: string; isRequired: boolean; status: GuidanceMilestoneStatus; attemptsUsed: number; attemptsAllowed: number }[];
  project: { status: GuidanceProjectStatus; requiresDesign: boolean; cyclesAvailable: number; buildSubmissions: number } | null;
  openAppeals: number;
  assessed: boolean;
  certificate: { revoked: boolean } | null;
  /** سؤال للمرشد توقّف عدّاده لأن المرشد طلب من الطالب معلومة. */
  inquiryAwaitingStudent: { id: string; subject: string } | null;
}

const act = (title: string, detail: string, page: StudentPage, milestoneId?: string): NextAction => ({ kind: 'ACT', title, detail, page, milestoneId });
const wait = (title: string, detail: string, page: StudentPage): NextAction => ({ kind: 'WAIT', title, detail, page });

function projectAction(project: NonNullable<StudentFacts['project']>): NextAction {
  switch (project.status) {
    case 'ASSIGNED':
      return project.requiresDesign
        ? act('سلّم تصميم مشروعك النهائي', 'يعتمده مرشدك قبل أن تبدأ التنفيذ.', 'project')
        : act('اعمل على مشروعك النهائي وسلّمه', 'التسليم الأول بلا مقابل من رصيدك.', 'project');
    case 'DESIGN_REVIEW':
      return wait('تصميم مشروعك عند مرشدك', 'يصلك إشعار باعتماده أو بما يُعدَّل.', 'project');
    case 'DESIGN_CHANGES':
      return act('عدّل تصميم مشروعك وأعد تسليمه', 'راجع ملاحظة مرشدك — إعادة التصميم بلا خصم.', 'project');
    case 'BUILDING':
      return act('نفّذ مشروعك النهائي وسلّمه', 'اعتُمد تصميمك.', 'project');
    case 'REVIEW':
      return wait('مشروعك النهائي عند مرشدك', 'يصلك إشعار بنتيجة المراجعة.', 'project');
    case 'CHANGES_REQUESTED':
      return project.cyclesAvailable > 0
        ? act('عدّل مشروعك وأعد تسليمه', 'راجع ملاحظة مرشدك — إعادة التسليم تستهلك دورة من باقتك.', 'project')
        : wait('استُنفدت دورات إعادة تسليم المشروع', 'تواصل مع مرشدك في جلسة — يحدّد معك الخطوة التالية.', 'project');
    case 'DEFENSE':
      return act('احجز جلسة للدفاع عن مشروعك', 'قُبل التنفيذ وبقي النقاش مع مرشدك.', 'sessions');
    case 'PASSED':
      return wait('ينتظر التقييم الختامي', 'اجتزت مراحلك ومشروعك — يسجّل مرشدك تقييمك فتصدر شهادتك.', 'report');
  }
}

export function studentNextAction(f: StudentFacts): NextAction {
  if (f.status === 'COMPLETED') {
    return f.certificate && !f.certificate.revoked
      ? { kind: 'DONE', title: 'مبروك — شهادتك جاهزة', detail: 'افتح تقريرك لتطبع شهادتك أو تشارك رابط التحقق منها.', page: 'report' }
      : { kind: 'DONE', title: 'اكتمل اشتراكك', detail: 'تقريرك محفوظ لك.', page: 'report' };
  }
  if (f.status === 'EXPIRED') {
    return { kind: 'DONE', title: 'انتهت مدة باقتك', detail: 'مراحلك وتسليماتك وتقريرك محفوظة — افتح تقريرك لترى ما أنجزت وما بقي.', page: 'report' };
  }
  if (f.status === 'CANCELLED' || f.status === 'PENDING_PAYMENT') {
    return { kind: 'DONE', title: 'الاشتراك غير قائم', detail: 'اختر باقة لتبدأ.', page: 'plans' };
  }
  if (f.status === 'PAUSED') return wait('اشتراكك موقوف مؤقتاً', 'يُستأنف بقرار الإدارة — مدتك لا تُحتسب أثناء الإيقاف.', 'sessions');
  if (f.status === 'PENDING_MATCH' || !f.hasMentor) {
    return wait('بانتظار تعيين مرشدك', 'نختار لك مرشداً مؤهلاً لمسارك ونُبلغك — مدة باقتك لم تبدأ.', 'sessions');
  }

  if (f.status === 'DIAGNOSIS') {
    if (!f.diagnosisDone) {
      return f.bookedSession
        ? wait('جلسة التشخيص محجوزة', 'حضّر أسئلتك وتقريرك — التفاصيل في صفحة الجلسات.', 'sessions')
        : act('احجز جلسة التشخيص', 'أول خطوة مع مرشدك: مراجعة تقريرك وتحديد بدايتك.', 'sessions');
    }
    if (f.baseline.exists && !f.baseline.submitted) return act('سلّم التحدي الأساسي', 'يقيس مستوى بدايتك ولا يُرسِب.', 'plan');
    if (f.baseline.exists && !f.baseline.assessed) return wait('التحدي الأساسي عند مرشدك', 'يقيّمه ثم يبني خطتك.', 'plan');
    if (f.plans.includes('PROPOSED')) return act('راجع خطتك واعتمدها', 'اعتمادها يبدأ مدة باقتك.', 'plan');
    return wait('يعدّ مرشدك خطتك', 'تصلك لتراجعها قبل اعتمادها — مدة باقتك لم تبدأ.', 'plan');
  }

  // ACTIVE
  if (f.inquiryAwaitingStudent) {
    return {
      kind: 'ACT',
      title: 'مرشدك يحتاج معلومة ليجيب سؤالك',
      detail: `«${f.inquiryAwaitingStudent.subject}» — مهلة الردّ متوقفة حتى تجيبه.`,
      page: 'inquiries',
      inquiryId: f.inquiryAwaitingStudent.id,
    };
  }
  if (f.openAppeals > 0) return wait('اعتراضك قيد البتّ', 'لا تسليم جديداً حتى يصلك القرار — ولا تُحتسب محاولة.', 'milestones');
  if (f.plans.includes('PROPOSED')) return act('راجع تعديل خطتك واعتمده', 'اقترح مرشدك إصداراً جديداً من خطتك.', 'plan');
  const current = f.milestones.find((m) => m.status !== 'PASSED' && m.status !== 'LOCKED');
  if (current) {
    switch (current.status) {
      case 'AVAILABLE':
        return act(`ابدأ «${current.title}»`, 'المرحلة التالية في خطتك متاحة.', 'milestone', current.milestoneId);
      case 'IN_PROGRESS':
        return act(`أكمل «${current.title}» وسلّمها`, 'سلّم دليلك حين يكتمل.', 'milestone', current.milestoneId);
      case 'CHANGES_REQUESTED':
        return current.attemptsUsed < current.attemptsAllowed
          ? act(`عدّل «${current.title}» وأعد تسليمها`, 'راجع ملاحظة مرشدك.', 'milestone', current.milestoneId)
          : wait(`استُنفدت محاولات «${current.title}»`, 'يحدّد مرشدك معك الخطوة التالية قبل محاولة أخرى — احجز جلسة إن لم يتواصل.', 'sessions');
      default:
        return wait(`«${current.title}» عند مرشدك`, 'يصلك إشعار بنتيجة المراجعة.', 'milestones');
    }
  }
  const requiredLeft = f.milestones.some((m) => m.isRequired && m.status !== 'PASSED');
  if (f.milestones.length === 0) return wait('يعدّ مرشدك خطتك', 'لا مراحل في خطتك بعد.', 'plan');
  if (f.project) return projectAction(f.project);
  return requiredLeft
    ? wait('مراحلك مقفلة', 'تُفتح بترتيب خطتك — راجع مرشدك.', 'milestones')
    : wait('يسند مرشدك مشروعك النهائي', 'اجتزت مراحل خطتك — المشروع النهائي الخطوة التالية.', 'project');
}

// ─────────────────────────────── المرشد ───────────────────────────────

export type MentorTaskType = 'QUESTION' | 'RISK' | 'REVIEW' | 'OUTCOME' | 'PLAN' | 'REMEDIAL' | 'ASSIGN_PROJECT' | 'DEFENSE' | 'FINAL';
export type MentorPage = 'journey' | 'review' | 'project' | 'completion' | 'sessions' | 'inquiry' | 'risk';

export interface MentorTask {
  type: MentorTaskType;
  title: string;
  /** منذ متى ينتظر — للترتيب وعرض مدة الانتظار. */
  since: Date;
  page: MentorPage;
  submissionId?: string;
  inquiryId?: string;
  riskFlagId?: string;
  /** لأسئلة الطالب: ما بقي من مهلة الردّ بدقائق العمل (سالب إن تجاوزها). */
  remainingMinutes?: number;
  /** يقترب من مهلته أو تجاوزها — يتقدّم الطابور. */
  urgent?: boolean;
}

export interface MentorFacts {
  status: GuidanceEnrollmentStatus;
  startsAt: Date | null;
  /** تسليمات تنتظر المراجعة. */
  pending: { id: string; kind: 'BASELINE' | 'MILESTONE' | 'PROJECT_DESIGN' | 'PROJECT'; title: string; submittedAt: Date }[];
  /** جلسات محجوزة مضى موعدها بلا نتيجة مسجّلة. */
  pastBooked: { id: string; endAt: Date }[];
  diagnosisDoneAt: Date | null;
  baselineAssessedAt: Date | null;
  plans: { status: GuidancePlanStatus; changeRequest: string | null; updatedAt: Date }[];
  milestones: { title: string; isRequired: boolean; status: GuidanceMilestoneStatus; attemptsUsed: number; attemptsAllowed: number; updatedAt: Date }[];
  project: { status: GuidanceProjectStatus; updatedAt: Date } | null;
  openAppeals: number;
  assessed: boolean;
  /** أسئلة الطالب التي عند المرشد الآن، بعدّادها. */
  inquiries: { id: string; subject: string; since: Date; remainingMinutes: number; urgent: boolean }[];
  /** تنبيهات تعثّر مفتوحة يملك المرشد إجراءها — `urgent` لما يحتاج تدخّلاً أو حان موعد متابعته. */
  risks: { id: string; reason: string; since: Date; urgent: boolean }[];
}

const KIND_LABEL: Record<MentorFacts['pending'][number]['kind'], string> = {
  BASELINE: 'التحدي الأساسي',
  MILESTONE: 'مرحلة',
  PROJECT_DESIGN: 'تصميم المشروع',
  PROJECT: 'المشروع النهائي',
};

/** ما ينتظر المرشد في اشتراك طالب واحد — كل بند بصفحته ومنذ متى. */
export function mentorTasks(f: MentorFacts): MentorTask[] {
  const tasks: MentorTask[] = [];
  for (const q of f.inquiries) {
    tasks.push({
      type: 'QUESTION',
      title: `أجب سؤال الطالب: ${q.subject}`,
      since: q.since,
      page: 'inquiry',
      inquiryId: q.id,
      remainingMinutes: q.remainingMinutes,
      urgent: q.urgent,
    });
  }
  for (const r of f.risks) {
    tasks.push({ type: 'RISK', title: `تابِع الطالب: ${r.reason}`, since: r.since, page: 'risk', riskFlagId: r.id, urgent: r.urgent });
  }
  for (const s of f.pending) {
    tasks.push({
      type: 'REVIEW',
      title: `راجِع ${KIND_LABEL[s.kind]}: ${s.title}`,
      since: s.submittedAt,
      page: s.kind === 'MILESTONE' ? 'review' : s.kind === 'BASELINE' ? 'journey' : 'project',
      submissionId: s.id,
    });
  }
  for (const s of f.pastBooked) tasks.push({ type: 'OUTCOME', title: 'سجّل نتيجة الجلسة', since: s.endAt, page: 'sessions' });

  const live = f.status === 'DIAGNOSIS' || f.status === 'ACTIVE';
  const open = f.plans.find((p) => p.status === 'DRAFT' || p.status === 'PROPOSED');
  const active = f.plans.some((p) => p.status === 'ACTIVE');
  if (live && open?.status === 'DRAFT') {
    tasks.push({
      type: 'PLAN',
      title: open.changeRequest ? 'عدّل الخطة كما طلب الطالب وأعد اقتراحها' : 'أكمل مسودة الخطة واقترحها',
      since: open.updatedAt,
      page: 'journey',
    });
  } else if (live && !open && !active && f.diagnosisDoneAt && f.baselineAssessedAt) {
    tasks.push({
      type: 'PLAN',
      title: 'ابنِ خطة الطالب',
      since: f.baselineAssessedAt > f.diagnosisDoneAt ? f.baselineAssessedAt : f.diagnosisDoneAt,
      page: 'journey',
    });
  }

  if (f.status === 'ACTIVE') {
    for (const m of f.milestones) {
      if (m.status === 'CHANGES_REQUESTED' && m.attemptsUsed >= m.attemptsAllowed) {
        tasks.push({ type: 'REMEDIAL', title: `استنفد محاولات «${m.title}» — تدخّل قبل محاولة إضافية`, since: m.updatedAt, page: 'journey' });
      }
    }
    const required = f.milestones.filter((m) => m.isRequired);
    const allPassed = required.length > 0 && required.every((m) => m.status === 'PASSED');
    if (allPassed && !f.project) {
      const last = required.reduce((latest, m) => (m.updatedAt > latest ? m.updatedAt : latest), required[0]!.updatedAt);
      tasks.push({ type: 'ASSIGN_PROJECT', title: 'أسنِد المشروع النهائي', since: last, page: 'project' });
    }
    if (f.project?.status === 'DEFENSE') {
      tasks.push({ type: 'DEFENSE', title: 'سجّل نتيجة الدفاع بعد جلسته', since: f.project.updatedAt, page: 'project' });
    }
  }
  // التقييم الختامي يُسجَّل ولو انتهت المدة — من أتمّ شروطه داخلها لا يُحرم.
  if ((f.status === 'ACTIVE' || f.status === 'EXPIRED') && !f.assessed && f.project?.status === 'PASSED' && f.openAppeals === 0) {
    const required = f.milestones.filter((m) => m.isRequired);
    if (required.length > 0 && required.every((m) => m.status === 'PASSED')) {
      tasks.push({ type: 'FINAL', title: 'سجّل التقييم الختامي لتصدر الشهادة', since: f.project.updatedAt, page: 'completion' });
    }
  }
  return sortMentorTasks(tasks);
}

/** ما يقترب من مهلة ردّه أو تجاوزها يتقدّم الطابور (الأقلّ بقاءً أولاً)، ثم الباقي بالأقدم. */
export function sortMentorTasks<T extends Pick<MentorTask, 'since' | 'urgent' | 'remainingMinutes'>>(tasks: T[]): T[] {
  return [...tasks].sort((a, b) => {
    if (Boolean(a.urgent) !== Boolean(b.urgent)) return a.urgent ? -1 : 1;
    if (a.urgent && b.urgent) return (a.remainingMinutes ?? 0) - (b.remainingMinutes ?? 0);
    return a.since.getTime() - b.since.getTime();
  });
}

/** الأيام الباقية من مدة الباقة — `null` قبل بدئها، وصفر بعد نهايتها. */
export function daysLeft(endsAt: Date | null, now: Date): number | null {
  if (!endsAt) return null;
  return Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / 86_400_000));
}
