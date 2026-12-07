/**
 * جاهزية شهادة طالبٍ واحد — دوال نقيّة بلا Prisma ولا Nest.
 *
 * لماذا: كان الأدمن يضغط «تسليم شهادة» فيرى رسالة الحارس الأول وحدها
 * («أكمل تسليم جميع الواجبات…») بلا اسم مهمة ولا سبب، والطالب يقول «سلّمت
 * كل شيء». هنا تُفكَّك كل شروط `CertificatesService` بنداً بنداً: ما المهمة
 * الناقصة، وبأي حالة هي (لم تُسلَّم / أُعيدت للتعديل / تنتظر المرشد)،
 * وعلى من الخطوة التالية — الطالب أم المرشد أم الإدارة.
 *
 * ⚠️ القواعد هنا **مرآة** لحرّاس `certificates.service.ts`:
 *   - `validateEnrollment`            → فحوص التسجيل والتمويل
 *   - `assertRequiredWorkCompleted`  → المهام المطلوبة والمشروع النهائي
 *   - `assertAutomaticCompletion`    → الحضور والدروس (يتجاوزها الإصدار اليدوي)
 * من غيّر حارساً هناك يغيّر مرآته هنا. وتقرير الطالب الواحد يُشغّل الحرّاس
 * الحقيقية أيضاً (`official`) ويقارن، فأي افتراق يظهر للأدمن تحذيراً صريحاً
 * لا حكماً خاطئاً صامتاً.
 */

export type ReadinessOwner = 'STUDENT' | 'MENTOR' | 'ADMIN';

export type CheckState = 'PASS' | 'FAIL' | 'WAIT' | 'SKIP';

/**
 * أين يُطبَّق الشرط:
 * - `ALWAYS`    حارسٌ لا يتجاوزه حتى الإصدار اليدوي من الإدارة.
 * - `AUTO_ONLY` شرط الإصدار التلقائي وحده؛ زرّ «تسليم شهادة» يتجاوزه.
 * - `CLAIM_ONLY` شرط استلام الطالب بنفسه وحده (الاستبيان).
 */
export type CheckScope = 'ALWAYS' | 'AUTO_ONLY' | 'CLAIM_ONLY';

export interface ReadinessCheck {
  key:
    | 'CERTIFICATE_ENABLED'
    | 'ENROLLMENT_ACTIVE'
    | 'FUNDING'
    | 'REQUIRED_WORK'
    | 'FINAL_PROJECT'
    | 'BOOTCAMP_ENDED'
    | 'ATTENDANCE'
    | 'LESSONS'
    | 'NAME_CONFIRMED'
    | 'FEEDBACK';
  label: string;
  state: CheckState;
  scope: CheckScope;
  detail: string;
  owner: ReadinessOwner | null;
}

export type SubmissionStatus =
  | 'PENDING'
  | 'SUBMITTED'
  | 'REVIEWED'
  | 'GRADED'
  | 'RETURNED';

export interface WorkInput {
  id: string;
  title: string;
  kind: 'HOMEWORK' | 'PROJECT';
  isRequired: boolean;
  maxScore: number;
  dueAt: Date | null;
  submission: {
    status: SubmissionStatus;
    score: number | null;
    certificatePassed: boolean | null;
    reviewedById: string | null;
    submittedAt: Date | null;
    reviewedAt: Date | null;
    feedback: string | null;
  } | null;
}

export type WorkState =
  /** لا تسليم إطلاقاً */
  | 'MISSING'
  /** صفّ تسليم بلا إرسال */
  | 'DRAFT'
  /** أعاده المرشد للتعديل — ينتظر نسخة جديدة من الطالب */
  | 'RETURNED'
  /** أُرسل وينتظر المرشد */
  | 'SUBMITTED'
  /** مراجعة أوّلية — ليست تقييماً نهائياً */
  | 'REVIEWED'
  /** قُيّم نهائياً */
  | 'GRADED';

export interface WorkItem extends WorkInput {
  state: WorkState;
  /** هل يدخل في قرار الشهادة أصلاً؟ */
  countsForCertificate: boolean;
  /** هل يمنع الشهادة الآن؟ */
  blocking: boolean;
  owner: ReadinessOwner | null;
  note: string;
}

export interface SessionInput {
  id: string;
  title: string;
  startAt: Date;
  endAt: Date;
  status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
  /** مسجّل مشاركاً في الجلسة وسُجّل حضوره */
  attended: boolean;
}

export type SessionState =
  | 'ATTENDED'
  | 'ABSENT'
  | 'UPCOMING'
  | 'CANCELLED'
  /** جلسة بحالة لا يقبلها الحارس (`NO_SHOW`) — تمنع الإصدار التلقائي للجميع */
  | 'INVALID_STATUS';

export interface SessionItem extends SessionInput {
  state: SessionState;
}

export interface ReadinessInput {
  now: Date;
  course: {
    kind: string;
    deliveryMode: string;
    endsAt: Date | null;
    hasCertificate: boolean;
    isFree: boolean;
    price: number;
  };
  enrollment: {
    status: string;
    expiresAt: Date | null;
    certificateManualPending: boolean;
    certificateNameConfirmedAt: Date | null;
  };
  /** دفعة `PAID` باسم الطالب على هذا المعسكر */
  paid: boolean;
  /** منحة وصول سارية مربوطة بالتسجيل (`activeGrantId`) */
  grantActive: boolean;
  certificate: { status: string } | null;
  sessions: SessionInput[];
  lessons: { total: number; completed: number };
  work: WorkInput[];
  feedbackSubmitted: boolean;
}

export type ReadinessStatus =
  | 'ISSUED'
  | 'REVOKED'
  /** شرطٌ لا يتجاوزه حتى الإصدار اليدوي */
  | 'BLOCKED'
  /** الشروط الصلبة مستوفاة، والحضور/الدروس ناقصة — قرار الإدارة */
  | 'MANUAL_OK'
  /** كل شيء مستوفٍ وينتظر الطالب تأكيد اسمه المطبوع */
  | 'AWAITING_NAME'
  /** كل شيء مستوفٍ — تصدر الآن */
  | 'READY';

export interface NextStep {
  owner: ReadinessOwner;
  text: string;
}

export interface Readiness {
  status: ReadinessStatus;
  headline: string;
  /** يقبل زرّ «تسليم شهادة» الآن؟ */
  manualIssuable: boolean;
  /** تصدر وحدها بلا تدخّل؟ */
  autoIssuable: boolean;
  waitingOn: ReadinessOwner[];
  checks: ReadinessCheck[];
  nextSteps: NextStep[];
  work: WorkItem[];
  sessions: SessionItem[];
  counts: {
    requiredTotal: number;
    requiredDone: number;
    projectsTotal: number;
    projectsPassed: number;
    sessionsElapsed: number;
    sessionsAttended: number;
  };
}

const SUBMITTED_STATES: SubmissionStatus[] = ['SUBMITTED', 'REVIEWED', 'GRADED'];

export const OWNER_LABELS: Record<ReadinessOwner, string> = {
  STUDENT: 'الطالب',
  MENTOR: 'المرشد',
  ADMIN: 'الإدارة',
};

/** المعسكر المباشر لا يُستدلّ على إتمامه من نسبة الدروس. */
export function isLiveBootcamp(course: ReadinessInput['course']): boolean {
  return course.kind === 'BOOTCAMP' && course.deliveryMode !== 'RECORDED';
}

function workState(item: WorkInput): WorkState {
  const status = item.submission?.status;
  if (!status) return 'MISSING';
  if (status === 'PENDING') return 'DRAFT';
  return status;
}

/** مشروعٌ يعدّه الحارس مجتازاً: تقييم نهائي + اعتماد اجتياز + مُراجِع مسجّل. */
export function projectPassed(item: WorkInput): boolean {
  const s = item.submission;
  return (
    !!s &&
    s.status === 'GRADED' &&
    s.certificatePassed === true &&
    s.reviewedById !== null
  );
}

function quoted(title: string): string {
  return `«${title}»`;
}

/** لماذا يمنع هذا البند الشهادة، وعلى من الخطوة التالية. */
function describeBlockingWork(
  item: WorkInput,
  state: WorkState,
  asProject: boolean,
): { owner: ReadinessOwner; note: string } {
  const feedback = item.submission?.feedback?.trim();
  const withFeedback = (text: string) =>
    feedback ? `${text} — ملاحظة المرشد: ${feedback}` : text;
  switch (state) {
    case 'MISSING':
      return { owner: 'STUDENT', note: 'لم يُسلَّم إطلاقاً على المنصة' };
    case 'DRAFT':
      return { owner: 'STUDENT', note: 'بدأه الطالب ولم يضغط إرسال' };
    case 'RETURNED':
      return {
        owner: 'STUDENT',
        note: withFeedback('أعاده المرشد للتعديل — يلزم أن يعيد الطالب تسليمه'),
      };
    case 'SUBMITTED':
      return {
        owner: 'MENTOR',
        note: asProject
          ? 'سلّمه الطالب وينتظر تقييم المرشد واعتماد اجتيازه'
          : 'سلّمه الطالب وينتظر المرشد',
      };
    case 'REVIEWED':
      return {
        owner: 'MENTOR',
        note: 'روجع مراجعة أوّلية فقط — يلزم تقييم نهائي مع «اجتاز»',
      };
    case 'GRADED':
      if (item.submission?.certificatePassed !== true)
        return {
          owner: 'MENTOR',
          note: withFeedback(
            'قيّمه المرشد نهائياً دون اعتماد الاجتياز — يعتمده أو يعيده للطالب للتعديل',
          ),
        };
      return {
        owner: 'MENTOR',
        note: 'معتمد بلا مُراجِع مسجّل — يلزم أن يعيد المرشد اعتماده',
      };
  }
}

function evaluateWork(input: ReadinessInput) {
  const live = isLiveBootcamp(input.course);
  const items: WorkItem[] = input.work.map((item) => {
    const state = workState(item);
    const isGuardedProject =
      item.kind === 'PROJECT' && (live || item.isRequired);
    const requiredOutstanding =
      item.isRequired &&
      !SUBMITTED_STATES.includes(item.submission?.status as SubmissionStatus);
    const projectOutstanding = isGuardedProject && !projectPassed(item);
    const blocking = requiredOutstanding || projectOutstanding;
    if (!blocking) {
      return {
        ...item,
        state,
        countsForCertificate: item.isRequired || isGuardedProject,
        blocking: false,
        owner: null,
        note:
          item.isRequired || isGuardedProject
            ? isGuardedProject
              ? 'مجتاز ومعتمد من المرشد'
              : 'مُسلَّم — يكفي للشهادة'
            : 'اختياري — لا يؤثّر على الشهادة',
      };
    }
    const { owner, note } = describeBlockingWork(item, state, isGuardedProject);
    return {
      ...item,
      state,
      countsForCertificate: true,
      blocking: true,
      owner,
      note,
    };
  });

  const required = items.filter((item) => item.isRequired);
  const requiredOutstanding = required.filter(
    (item) =>
      !SUBMITTED_STATES.includes(item.submission?.status as SubmissionStatus),
  );
  const projects = items.filter(
    (item) => item.kind === 'PROJECT' && (live || item.isRequired),
  );
  const projectsPending = projects.filter((item) => !projectPassed(item));
  return { items, required, requiredOutstanding, projects, projectsPending, live };
}

function evaluateSessions(input: ReadinessInput): SessionItem[] {
  return input.sessions
    .slice()
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .map((session) => {
      let state: SessionState;
      if (session.status === 'CANCELLED') state = 'CANCELLED';
      else if (session.status === 'NO_SHOW') state = 'INVALID_STATUS';
      else if (session.endAt > input.now) state = 'UPCOMING';
      else state = session.attended ? 'ATTENDED' : 'ABSENT';
      return { ...session, state };
    });
}

function list(items: { title: string }[], max = 3): string {
  const names = items.slice(0, max).map((item) => quoted(item.title));
  const rest = items.length - names.length;
  return rest > 0 ? `${names.join('، ')} و${rest} غيرها` : names.join('، ');
}

export function evaluateReadiness(input: ReadinessInput): Readiness {
  const checks: ReadinessCheck[] = [];
  const nextSteps: NextStep[] = [];
  const { now, course, enrollment } = input;

  // ── 1. الشهادة مفعّلة للمعسكر ──
  checks.push(
    course.hasCertificate
      ? {
          key: 'CERTIFICATE_ENABLED',
          label: 'المعسكر يمنح شهادة',
          state: 'PASS',
          scope: 'ALWAYS',
          detail: 'شهادة الإتمام مفعّلة',
          owner: null,
        }
      : {
          key: 'CERTIFICATE_ENABLED',
          label: 'المعسكر يمنح شهادة',
          state: 'FAIL',
          scope: 'ALWAYS',
          detail: 'خيار «يوجد شهادة إتمام» مطفأ في إعدادات المعسكر',
          owner: 'ADMIN',
        },
  );
  if (!course.hasCertificate)
    nextSteps.push({
      owner: 'ADMIN',
      text: 'فعّل «يوجد شهادة إتمام» من إعدادات المعسكر',
    });

  // ── 2. التسجيل سارٍ ──
  const statusOk = ['ACTIVE', 'COMPLETED'].includes(enrollment.status);
  const expired =
    enrollment.status !== 'COMPLETED' &&
    !!enrollment.expiresAt &&
    enrollment.expiresAt <= now;
  const enrollmentOk = statusOk && !expired;
  checks.push({
    key: 'ENROLLMENT_ACTIVE',
    label: 'التسجيل سارٍ',
    state: enrollmentOk ? 'PASS' : 'FAIL',
    scope: 'ALWAYS',
    detail: enrollmentOk
      ? enrollment.status === 'COMPLETED'
        ? 'التسجيل مكتمل'
        : 'التسجيل نشط'
      : !statusOk
        ? 'وصول الطالب مسحوب أو ملغى'
        : 'انتهت مدة وصول الطالب',
    owner: enrollmentOk ? null : 'ADMIN',
  });
  if (!enrollmentOk)
    nextSteps.push({ owner: 'ADMIN', text: 'أعد وصول الطالب للمعسكر أولاً' });

  // ── 3. التمويل: دفعة أو منحة ──
  const paidCourse = !course.isFree && course.price > 0;
  const funded = !paidCourse || input.paid || input.grantActive;
  checks.push({
    key: 'FUNDING',
    label: 'الدفع أو المقعد الممنوح',
    state: funded ? 'PASS' : 'FAIL',
    scope: 'ALWAYS',
    detail: !paidCourse
      ? 'معسكر مجاني'
      : input.paid
        ? 'دفعة مكتملة باسمه'
        : input.grantActive
          ? 'مقعد ممنوح من الإدارة'
          : 'لا دفعة مكتملة ولا مقعد ممنوح باسمه على هذا المعسكر',
    owner: funded ? null : 'ADMIN',
  });
  if (!funded)
    nextSteps.push({
      owner: 'ADMIN',
      text: 'تحقّق من دفعته في المعاملات أو امنحه مقعداً',
    });

  // ── 4. المهام المطلوبة والمشروع النهائي ──
  const work = evaluateWork(input);
  checks.push({
    key: 'REQUIRED_WORK',
    label: 'تسليم المهام المطلوبة',
    state: work.requiredOutstanding.length ? 'FAIL' : 'PASS',
    scope: 'ALWAYS',
    detail: !work.required.length
      ? 'لا مهام مطلوبة في هذا المعسكر'
      : work.requiredOutstanding.length
        ? `ناقص ${work.requiredOutstanding.length} من ${work.required.length}: ${list(work.requiredOutstanding)}`
        : `سلّم كل المطلوب (${work.required.length})`,
    owner: work.requiredOutstanding.length ? 'STUDENT' : null,
  });

  const noProjectForLive = work.live && work.projects.length === 0;
  const projectOwners = new Set(
    work.items
      .filter((item) => item.blocking && work.projects.includes(item))
      .map((item) => item.owner),
  );
  checks.push({
    key: 'FINAL_PROJECT',
    label: 'اعتماد المشروع النهائي',
    state: noProjectForLive || work.projectsPending.length ? 'FAIL' : 'PASS',
    scope: 'ALWAYS',
    detail: noProjectForLive
      ? 'المعسكر المباشر بلا مشروع نهائي — الشهادة تشترط مشروعاً معتمداً'
      : !work.projects.length
        ? 'لا مشروع نهائي مشروط في هذا المعسكر'
        : work.projectsPending.length
          ? `غير معتمد: ${list(work.projectsPending)}`
          : 'اعتمد المرشد اجتياز المشروع',
    owner: noProjectForLive
      ? 'ADMIN'
      : work.projectsPending.length
        ? projectOwners.has('STUDENT')
          ? 'STUDENT'
          : 'MENTOR'
        : null,
  });
  if (noProjectForLive)
    nextSteps.push({
      owner: 'ADMIN',
      text: 'أضف للمعسكر مهمة من نوع «مشروع نهائي» — بدونها لا تصدر شهادة لأحد',
    });
  for (const item of work.items.filter((row) => row.blocking))
    nextSteps.push({ owner: item.owner!, text: `${quoted(item.title)}: ${item.note}` });

  // ── 5. شروط الإتمام التلقائي (يتجاوزها الإصدار اليدوي) ──
  const sessions = evaluateSessions(input);
  const counted = sessions.filter((s) => s.state !== 'CANCELLED');
  const elapsed = counted.filter(
    (s) => s.state === 'ATTENDED' || s.state === 'ABSENT',
  );
  const attended = counted.filter((s) => s.state === 'ATTENDED');
  let autoBlocked = false;
  if (work.live) {
    const ended = !!course.endsAt && course.endsAt <= now;
    if (!ended) autoBlocked = true;
    checks.push({
      key: 'BOOTCAMP_ENDED',
      label: 'انتهاء فترة المعسكر',
      state: ended ? 'PASS' : 'WAIT',
      scope: 'AUTO_ONLY',
      detail: ended
        ? 'انتهت فترة المعسكر'
        : course.endsAt
          ? 'لم تنتهِ فترة المعسكر بعد'
          : 'المعسكر بلا تاريخ نهاية — الإصدار التلقائي لا يعمل',
      owner: ended || course.endsAt ? null : 'ADMIN',
    });

    const absent = counted.filter((s) => s.state === 'ABSENT');
    const upcoming = counted.filter((s) => s.state === 'UPCOMING');
    const invalid = counted.filter((s) => s.state === 'INVALID_STATUS');
    const attendanceOk =
      counted.length > 0 && !absent.length && !upcoming.length && !invalid.length;
    if (!attendanceOk) autoBlocked = true;
    checks.push({
      key: 'ATTENDANCE',
      label: 'الحضور في كل الجلسات',
      state: attendanceOk ? 'PASS' : absent.length || invalid.length || !counted.length ? 'FAIL' : 'WAIT',
      scope: 'AUTO_ONLY',
      detail: !counted.length
        ? 'لا جلسات في المعسكر'
        : [
            `حضر ${attended.length} من ${elapsed.length} جلسة منقضية`,
            absent.length ? `غاب عن: ${list(absent)}` : '',
            upcoming.length ? `${upcoming.length} جلسة لم تنتهِ بعد` : '',
            invalid.length
              ? `${list(invalid)} بحالة «لم يحضر أحد» — تمنع الإصدار التلقائي`
              : '',
          ]
            .filter(Boolean)
            .join(' — '),
      owner: attendanceOk ? null : absent.length || invalid.length ? 'ADMIN' : null,
    });
  }
  if (!work.live || course.deliveryMode !== 'LIVE') {
    const lessonsOk =
      input.lessons.total > 0 && input.lessons.completed === input.lessons.total;
    if (!lessonsOk) autoBlocked = true;
    checks.push({
      key: 'LESSONS',
      label: 'إتمام الدروس',
      state: lessonsOk ? 'PASS' : 'FAIL',
      scope: 'AUTO_ONLY',
      detail: input.lessons.total
        ? `أتمّ ${input.lessons.completed} من ${input.lessons.total} درساً`
        : 'لا دروس في المعسكر',
      owner: lessonsOk ? null : 'STUDENT',
    });
  } else {
    checks.push({
      key: 'LESSONS',
      label: 'إتمام الدروس',
      state: 'SKIP',
      scope: 'AUTO_ONLY',
      detail: `المعسكر المباشر يُحكم بالحضور لا بالدروس (أتمّ ${input.lessons.completed} من ${input.lessons.total})`,
      owner: null,
    });
  }

  // ── 6. تأكيد الاسم والاستبيان ──
  const nameConfirmed = !!enrollment.certificateNameConfirmedAt;
  checks.push({
    key: 'NAME_CONFIRMED',
    label: 'تأكيد الاسم المطبوع',
    state: nameConfirmed ? 'PASS' : 'WAIT',
    scope: 'ALWAYS',
    detail: nameConfirmed
      ? 'أكّد الطالب اسمه'
      : 'الطالب لم يؤكّد اسمه المطبوع بعد — الشهادة تصدر فور تأكيده',
    owner: nameConfirmed ? null : 'STUDENT',
  });
  if (course.kind === 'BOOTCAMP')
    checks.push({
      key: 'FEEDBACK',
      label: 'استبيان ختام المعسكر',
      state: input.feedbackSubmitted ? 'PASS' : 'WAIT',
      scope: 'CLAIM_ONLY',
      detail: input.feedbackSubmitted
        ? 'أرسل الاستبيان'
        : 'لم يرسله — شرطٌ لاستلامه بنفسه فقط، لا لإصدار الإدارة',
      owner: input.feedbackSubmitted ? null : 'STUDENT',
    });

  // ── الحكم ──
  const hardFail = checks.some((c) => c.scope === 'ALWAYS' && c.state === 'FAIL');
  const manualIssuable = !input.certificate && !hardFail;
  const autoIssuable = manualIssuable && !autoBlocked;
  const counts = {
    requiredTotal: work.required.length,
    requiredDone: work.required.length - work.requiredOutstanding.length,
    projectsTotal: work.projects.length,
    projectsPassed: work.projects.length - work.projectsPending.length,
    sessionsElapsed: elapsed.length,
    sessionsAttended: attended.length,
  };

  let status: ReadinessStatus;
  let headline: string;
  let waitingOn: ReadinessOwner[];
  if (input.certificate) {
    status = input.certificate.status === 'ISSUED' ? 'ISSUED' : 'REVOKED';
    headline = status === 'ISSUED' ? 'الشهادة صادرة' : 'الشهادة مسحوبة';
    waitingOn = [];
    nextSteps.length = 0;
  } else if (hardFail) {
    status = 'BLOCKED';
    waitingOn = [...new Set(nextSteps.map((step) => step.owner))];
    headline = `لا تصدر بعد — ${nextSteps[0]?.text ?? 'شرط غير مستوفٍ'}`;
  } else if (!nameConfirmed && (autoIssuable || enrollment.certificateManualPending)) {
    status = 'AWAITING_NAME';
    waitingOn = ['STUDENT'];
    headline = enrollment.certificateManualPending
      ? 'أصدرتها الإدارة — تنتظر تأكيد الطالب لاسمه'
      : 'مستوفٍ لكل الشروط — ينتظر تأكيد الطالب لاسمه';
    nextSteps.push({
      owner: 'STUDENT',
      text: 'يؤكّد اسمه المطبوع من صفحة «شهاداتي» لتصدر فوراً',
    });
  } else if (!autoIssuable) {
    status = 'MANUAL_OK';
    waitingOn = ['ADMIN'];
    headline =
      'الواجبات والمشروع مكتملة؛ الحضور أو الدروس ناقصة — يمكنك إصدارها يدوياً';
    nextSteps.push({
      owner: 'ADMIN',
      text: 'قرّر: اضغط «تسليم شهادة» لتجاوز الحضور والدروس، أو انتظر استيفاءها',
    });
  } else {
    status = 'READY';
    waitingOn = ['ADMIN'];
    headline = 'مستوفٍ لكل الشروط — اضغط «تسليم شهادة» إن لم تصدر وحدها';
  }

  return {
    status,
    headline,
    manualIssuable,
    autoIssuable,
    waitingOn,
    checks,
    nextSteps,
    work: work.items,
    sessions,
    counts,
  };
}
