import { describe, expect, it } from 'vitest';
import { daysLeft, mentorTasks, studentNextAction, type MentorFacts, type StudentFacts } from './dashboard-rules';

const student = (patch: Partial<StudentFacts> = {}): StudentFacts => ({
  status: 'ACTIVE',
  hasMentor: true,
  bookedSession: null,
  diagnosisDone: true,
  baseline: { exists: true, submitted: true, assessed: true },
  plans: ['ACTIVE'],
  milestones: [],
  project: null,
  openAppeals: 0,
  assessed: false,
  certificate: null,
  inquiryAwaitingStudent: null,
  ...patch,
});
const m = (status: StudentFacts['milestones'][number]['status'], title = 'الأساس', used = 0, allowed = 3) => ({
  milestoneId: `m-${title}`,
  title,
  isRequired: true,
  status,
  attemptsUsed: used,
  attemptsAllowed: allowed,
});

describe('studentNextAction — §34', () => {
  it('قبل المرشد وفي التشخيص: خطوة واحدة واضحة في كل حالة', () => {
    expect(studentNextAction(student({ status: 'PENDING_MATCH', hasMentor: false }))).toMatchObject({ kind: 'WAIT', title: 'بانتظار تعيين مرشدك' });
    const diagnosis = { status: 'DIAGNOSIS' as const, plans: [], diagnosisDone: false, baseline: { exists: true, submitted: false, assessed: false } };
    expect(studentNextAction(student(diagnosis))).toMatchObject({ kind: 'ACT', title: 'احجز جلسة التشخيص', page: 'sessions' });
    expect(studentNextAction(student({ ...diagnosis, bookedSession: { purpose: 'DIAGNOSIS' } }))).toMatchObject({ kind: 'WAIT', page: 'sessions' });
    expect(studentNextAction(student({ ...diagnosis, diagnosisDone: true }))).toMatchObject({ kind: 'ACT', title: 'سلّم التحدي الأساسي', page: 'plan' });
    expect(studentNextAction(student({ ...diagnosis, diagnosisDone: true, baseline: { exists: true, submitted: true, assessed: false } }))).toMatchObject({ kind: 'WAIT' });
    expect(
      studentNextAction(student({ ...diagnosis, diagnosisDone: true, baseline: { exists: true, submitted: true, assessed: true }, plans: ['PROPOSED'] })),
    ).toMatchObject({ kind: 'ACT', title: 'راجع خطتك واعتمدها' });
  });

  it('المرحلة الحالية تحدّد الخطوة، ونفاد المحاولات انتظارٌ للمرشد لا خطوة للطالب', () => {
    expect(studentNextAction(student({ milestones: [m('PASSED', 'أ'), m('AVAILABLE', 'ب'), m('LOCKED', 'ج')] }))).toMatchObject({
      kind: 'ACT',
      title: 'ابدأ «ب»',
      page: 'milestone',
      milestoneId: 'm-ب',
    });
    expect(studentNextAction(student({ milestones: [m('SUBMITTED')] }))).toMatchObject({ kind: 'WAIT', page: 'milestones' });
    expect(studentNextAction(student({ milestones: [m('CHANGES_REQUESTED', 'أ', 1)] }))).toMatchObject({ kind: 'ACT', page: 'milestone' });
    expect(studentNextAction(student({ milestones: [m('CHANGES_REQUESTED', 'أ', 3)] }))).toMatchObject({ kind: 'WAIT', page: 'sessions' });
  });

  it('معلومة يطلبها المرشد لسؤال الطالب تسبق كل شيء: مهلة الردّ متوقفة عليه', () => {
    expect(studentNextAction(student({ inquiryAwaitingStudent: { id: 'q1', subject: 'خطأ ٤٠٩' }, milestones: [m('IN_PROGRESS')] }))).toMatchObject({
      kind: 'ACT',
      page: 'inquiries',
      inquiryId: 'q1',
    });
  });

  it('الاعتراض المفتوح وتعديل الخطة المقترح يسبقان المراحل', () => {
    expect(studentNextAction(student({ openAppeals: 1, milestones: [m('CHANGES_REQUESTED')] }))).toMatchObject({ kind: 'WAIT', title: 'اعتراضك قيد البتّ' });
    expect(studentNextAction(student({ plans: ['ACTIVE', 'PROPOSED'], milestones: [m('IN_PROGRESS')] }))).toMatchObject({ kind: 'ACT', page: 'plan' });
  });

  it('بعد المراحل: المشروع بحالاته، ثم التقييم الختامي', () => {
    const done = { milestones: [m('PASSED')] };
    expect(studentNextAction(student(done))).toMatchObject({ kind: 'WAIT', page: 'project' });
    const project = (status: NonNullable<StudentFacts['project']>['status'], cyclesAvailable = 1, requiresDesign = false) =>
      student({ ...done, project: { status, requiresDesign, cyclesAvailable, buildSubmissions: 1 } });
    expect(studentNextAction(project('ASSIGNED', 1, true))).toMatchObject({ kind: 'ACT', title: 'سلّم تصميم مشروعك النهائي' });
    expect(studentNextAction(project('CHANGES_REQUESTED', 0))).toMatchObject({ kind: 'WAIT' });
    expect(studentNextAction(project('CHANGES_REQUESTED', 1))).toMatchObject({ kind: 'ACT' });
    expect(studentNextAction(project('DEFENSE'))).toMatchObject({ kind: 'ACT', page: 'sessions' });
    expect(studentNextAction(project('PASSED'))).toMatchObject({ kind: 'WAIT', page: 'report' });
  });

  it('المكتمل والمنتهي يذهبان للتقرير', () => {
    expect(studentNextAction(student({ status: 'COMPLETED', certificate: { revoked: false } }))).toMatchObject({ kind: 'DONE', page: 'report', title: 'مبروك — شهادتك جاهزة' });
    expect(studentNextAction(student({ status: 'EXPIRED' }))).toMatchObject({ kind: 'DONE', page: 'report' });
  });
});

const at = (hoursAgo: number) => new Date(Date.UTC(2026, 9, 10, 12) - hoursAgo * 3_600_000);
const mentor = (patch: Partial<MentorFacts> = {}): MentorFacts => ({
  status: 'ACTIVE',
  startsAt: at(200),
  pending: [],
  pastBooked: [],
  diagnosisDoneAt: at(190),
  baselineAssessedAt: at(180),
  plans: [{ status: 'ACTIVE', changeRequest: null, updatedAt: at(170) }],
  milestones: [],
  project: null,
  openAppeals: 0,
  assessed: false,
  inquiries: [],
  risks: [],
  ...patch,
});
const pm = (status: MentorFacts['milestones'][number]['status'], used = 0, hoursAgo = 5): MentorFacts['milestones'][number] => ({
  title: 'الأساس',
  isRequired: true,
  status,
  attemptsUsed: used,
  attemptsAllowed: 3,
  updatedAt: at(hoursAgo),
});

describe('mentorTasks — طابور الإجراءات', () => {
  it('الأقدم أولاً، وكل تسليم بصفحته', () => {
    const tasks = mentorTasks(
      mentor({
        pending: [
          { id: 's2', kind: 'PROJECT', title: 'نظام حجز', submittedAt: at(2) },
          { id: 's1', kind: 'MILESTONE', title: 'الأساس', submittedAt: at(30) },
        ],
        pastBooked: [{ id: 'x', endAt: at(10) }],
      }),
    );
    expect(tasks.map((t) => [t.type, t.page])).toEqual([
      ['REVIEW', 'review'],
      ['OUTCOME', 'sessions'],
      ['REVIEW', 'project'],
    ]);
    expect(tasks[0]).toMatchObject({ submissionId: 's1' });
  });

  it('الخطة: تُبنى بعد التشخيص وتقييم التحدي، والمسودة بطلب الطالب تُعاد', () => {
    expect(mentorTasks(mentor({ status: 'DIAGNOSIS', plans: [] })).map((t) => t.title)).toEqual(['ابنِ خطة الطالب']);
    expect(mentorTasks(mentor({ status: 'DIAGNOSIS', plans: [], baselineAssessedAt: null }))).toEqual([]);
    expect(
      mentorTasks(mentor({ status: 'DIAGNOSIS', plans: [{ status: 'DRAFT', changeRequest: 'أريد البدء بالمتقدم', updatedAt: at(3) }] }))[0]?.title,
    ).toContain('كما طلب الطالب');
    expect(mentorTasks(mentor({ plans: [{ status: 'PROPOSED', changeRequest: null, updatedAt: at(3) }] }))).toEqual([]);
  });

  it('التدخل العلاجي، وإسناد المشروع، والدفاع، والتقييم الختامي', () => {
    expect(mentorTasks(mentor({ milestones: [pm('CHANGES_REQUESTED', 3)] })).map((t) => t.type)).toEqual(['REMEDIAL']);
    expect(mentorTasks(mentor({ milestones: [pm('CHANGES_REQUESTED', 2)] }))).toEqual([]);
    expect(mentorTasks(mentor({ milestones: [pm('PASSED')] })).map((t) => t.type)).toEqual(['ASSIGN_PROJECT']);
    expect(mentorTasks(mentor({ milestones: [pm('PASSED')], project: { status: 'DEFENSE', updatedAt: at(1) } })).map((t) => t.type)).toEqual(['DEFENSE']);
    const ready = { milestones: [pm('PASSED')], project: { status: 'PASSED' as const, updatedAt: at(1) } };
    expect(mentorTasks(mentor(ready)).map((t) => [t.type, t.page])).toEqual([['FINAL', 'completion']]);
    // اعتراض مفتوح أو تقييم مسجَّل ⇒ لا تقييم ختامي منتظراً. ومن انتهت مدته وقد أتمّ يبقى في الطابور.
    expect(mentorTasks(mentor({ ...ready, openAppeals: 1 }))).toEqual([]);
    expect(mentorTasks(mentor({ ...ready, assessed: true }))).toEqual([]);
    expect(mentorTasks(mentor({ ...ready, status: 'EXPIRED' })).map((t) => t.type)).toEqual(['FINAL']);
  });
});

describe('أسئلة الطالب في طابور المرشد', () => {
  it('السؤال القريب من مهلته يتقدّم ولو كان أحدث، والأقلّ بقاءً أولاً', () => {
    const tasks = mentorTasks(
      mentor({
        pending: [{ id: 's1', kind: 'MILESTONE', title: 'الأساس', submittedAt: at(40) }],
        inquiries: [
          { id: 'q-calm', subject: 'سؤال هادئ', since: at(1), remainingMinutes: 400, urgent: false },
          { id: 'q-near', subject: 'سؤال قريب', since: at(3), remainingMinutes: 50, urgent: true },
          { id: 'q-late', subject: 'سؤال متأخر', since: at(9), remainingMinutes: -30, urgent: true },
        ],
      }),
    );
    expect(tasks.map((t) => t.inquiryId ?? t.submissionId)).toEqual(['q-late', 'q-near', 's1', 'q-calm']);
    expect(tasks[0]).toMatchObject({ type: 'QUESTION', page: 'inquiry', remainingMinutes: -30 });
  });
});

describe('daysLeft', () => {
  it('قبل البدء null، وبعد النهاية صفر', () => {
    const now = new Date('2026-10-10T12:00:00Z');
    expect(daysLeft(null, now)).toBeNull();
    expect(daysLeft(new Date('2026-10-12T11:00:00Z'), now)).toBe(2);
    expect(daysLeft(new Date('2026-10-01T00:00:00Z'), now)).toBe(0);
  });
});
