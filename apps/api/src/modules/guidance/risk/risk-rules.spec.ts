import { describe, expect, it } from 'vitest';
import { GUIDANCE_RISK_SEVERITY_LABELS, GUIDANCE_RISK_TYPES } from '@etra/validators';
import { STUDENT_NUDGE, defaultFollowUp, detectRisks, followUpBlock, inactiveDays, riyadhDay, studentHasStep, type RiskFacts } from './risk-rules';

const NOW = new Date('2026-10-20T10:00:00.000Z');
const ago = (days: number, hours = 0) => new Date(NOW.getTime() - days * 86_400_000 - hours * 3_600_000);

type Milestone = RiskFacts['milestones'][number];
const milestone = (over: Partial<Milestone> = {}): Milestone => ({
  milestoneId: 'm1',
  title: 'خدمة REST أولى',
  status: 'IN_PROGRESS',
  failedReviews: 0,
  attemptsUsed: 0,
  attemptsAllowed: 3,
  estimatedHours: 10,
  startedAt: ago(1),
  firstSubmittedAt: null,
  firstDecision: null,
  ...over,
});
const facts = (over: Partial<RiskFacts> = {}): RiskFacts => ({
  startsAt: ago(30),
  lastActivityAt: ago(1),
  pendingReviews: 0,
  openAppeals: 0,
  milestones: [milestone()],
  missedSessions: [],
  project: null,
  ...over,
});
const types = (f: RiskFacts, excluded?: ReadonlySet<string>) => detectRisks(f, NOW, excluded).map((s) => s.type);

describe('غياب النشاط', () => {
  it('سبعة أيام بلا نشاط تنبيه، وأسبوعان تدخّل', () => {
    expect(types(facts({ lastActivityAt: ago(6, 23) }))).toEqual([]);
    const week = detectRisks(facts({ lastActivityAt: ago(7) }), NOW);
    expect(week).toHaveLength(1);
    expect(week[0]).toMatchObject({ type: 'INACTIVITY', severity: 'ATTENTION', reason: 'لا نشاط من الطالب منذ ٧ أيام' });
    expect(detectRisks(facts({ lastActivityAt: ago(15) }), NOW)[0]).toMatchObject({ severity: 'HIGH', reason: 'لا نشاط من الطالب منذ ١٥ يوماً' });
  });

  it('أسبوع غياب جديد حدث جديد، والفحص المتكرر في الأسبوع نفسه الحدث نفسه', () => {
    const key = (days: number) => detectRisks(facts({ lastActivityAt: new Date('2026-10-01T08:00:00.000Z') }), new Date(new Date('2026-10-01T08:00:00.000Z').getTime() + days * 86_400_000))[0]?.dedupeKey;
    expect(key(7)).toBe('inactivity:2026-10-01:w1');
    expect(key(9)).toBe(key(7));
    expect(key(14)).toBe('inactivity:2026-10-01:w2');
  });

  it('من ينتظر مرشده أو اعتراضه ليس غائباً', () => {
    expect(types(facts({ lastActivityAt: ago(20), pendingReviews: 1 }))).toEqual([]);
    expect(types(facts({ lastActivityAt: ago(20), openAppeals: 1 }))).toEqual([]);
    expect(types(facts({ lastActivityAt: ago(20), milestones: [milestone({ status: 'UNDER_REVIEW' })] }))).toEqual([]);
    expect(types(facts({ lastActivityAt: ago(20), milestones: [milestone({ status: 'PASSED' })], project: { id: 'p', status: 'DEFENSE', dueAt: null } }))).toEqual([]);
  });

  it('قبل أي نشاط يُحسب من بدء المدة', () => {
    const never = detectRisks(facts({ lastActivityAt: null, startsAt: ago(8), milestones: [milestone({ status: 'AVAILABLE', startedAt: null })] }), NOW);
    expect(never.map((s) => s.type)).toEqual(['INACTIVITY']);
    // لا «آخر نشاط» لمن لم ينشط: الدليل يقول من أين بدأ العدّ.
    expect(never[0]!.evidence[0]!.label).toBe('بدء المدة — بلا نشاط بعده');
    expect(detectRisks(facts({ lastActivityAt: ago(8) }), NOW)[0]!.evidence[0]!.label).toBe('آخر نشاط');
    expect(types(facts({ lastActivityAt: null, startsAt: null }))).toEqual([]);
  });

  it('الأيام المستثناة لا تُحسب على الطالب', () => {
    const since = ago(9);
    const excluded = new Set([riyadhDay(ago(5)), riyadhDay(ago(4)), riyadhDay(ago(3))]);
    expect(inactiveDays(since, NOW, new Set())).toBe(9);
    expect(inactiveDays(since, NOW, excluded)).toBe(6);
    expect(types(facts({ lastActivityAt: since }), excluded)).toEqual([]);
    expect(inactiveDays(NOW, ago(1), new Set())).toBe(0);
  });
});

describe('المحاولات والجلسات والتسليم السريع والمشروع', () => {
  it('ثلاث محاولات غير ناجحة: تدخّل إن استُنفدت المحاولات، وانتباه إن بقي منها', () => {
    const exhausted = facts({ milestones: [milestone({ status: 'CHANGES_REQUESTED', failedReviews: 3, attemptsUsed: 3 })] });
    expect(detectRisks(exhausted, NOW)[0]).toMatchObject({ type: 'FAILED_ATTEMPTS', severity: 'HIGH', dedupeKey: 'failed:m1:3' });
    const granted = facts({ milestones: [milestone({ status: 'CHANGES_REQUESTED', failedReviews: 3, attemptsUsed: 3, attemptsAllowed: 4 })] });
    expect(detectRisks(granted, NOW)[0]).toMatchObject({ severity: 'ATTENTION' });
    expect(types(facts({ milestones: [milestone({ status: 'CHANGES_REQUESTED', failedReviews: 2, attemptsUsed: 2 })] }))).toEqual([]);
    expect(types(facts({ milestones: [milestone({ status: 'PASSED', failedReviews: 3, attemptsUsed: 4, attemptsAllowed: 4 })] }))).toEqual([]);
  });

  it('استنفاد المحاولات ليس غياب نشاط: الخطوة عند المرشد', () => {
    const f = facts({ lastActivityAt: ago(10), milestones: [milestone({ status: 'CHANGES_REQUESTED', failedReviews: 3, attemptsUsed: 3 })] });
    expect(studentHasStep(f)).toBe(false);
    expect(types(f)).toEqual(['FAILED_ATTEMPTS']);
  });

  it('غياب جلستين انتباه، وثلاث تدخّل، والمفتاح آخر غياب', () => {
    const two = facts({ missedSessions: [{ id: 's1', startAt: ago(9) }, { id: 's2', startAt: ago(2) }] });
    expect(detectRisks(two, NOW)[0]).toMatchObject({ type: 'MISSED_SESSIONS', severity: 'ATTENTION', reason: 'غاب الطالب عن جلستين', dedupeKey: 'missed:s2' });
    const three = facts({ missedSessions: [...two.missedSessions, { id: 's3', startAt: ago(1) }] });
    expect(detectRisks(three, NOW)[0]).toMatchObject({ severity: 'HIGH', dedupeKey: 'missed:s3' });
    expect(types(facts({ missedSessions: [{ id: 's1', startAt: ago(2) }] }))).toEqual([]);
  });

  it('تسليم سريع طُلب تعديله إشارة؛ السريع المقبول أو البطيء ليس كذلك', () => {
    const start = ago(3);
    const quick = (over: Partial<Milestone>) =>
      facts({ milestones: [milestone({ status: 'CHANGES_REQUESTED', failedReviews: 1, attemptsUsed: 1, startedAt: start, firstSubmittedAt: new Date(start.getTime() + 20 * 60_000), firstDecision: 'CHANGES_REQUESTED', ...over })] });
    expect(detectRisks(quick({}), NOW)[0]).toMatchObject({ type: 'RUSHED_WEAK_EVIDENCE', severity: 'ATTENTION', dedupeKey: 'rushed:m1' });
    expect(types(quick({ firstDecision: 'PASSED' }))).toEqual([]);
    expect(types(quick({ firstSubmittedAt: new Date(start.getTime() + 90 * 60_000) }))).toEqual([]);
    expect(types(quick({ status: 'PASSED' }))).toEqual([]);
  });

  it('المشروع المتأخر عن موعده والخطوة على الطالب', () => {
    const late = (days: number, status: 'BUILDING' | 'REVIEW' = 'BUILDING') =>
      facts({ milestones: [milestone({ status: 'PASSED' })], project: { id: 'p1', status, dueAt: ago(days) } });
    expect(detectRisks(late(2), NOW)[0]).toMatchObject({ type: 'PROJECT_LATE', severity: 'ATTENTION', reason: 'تأخّر تسليم المشروع النهائي يومين عن موعده' });
    expect(detectRisks(late(8), NOW)[0]).toMatchObject({ severity: 'HIGH' });
    expect(types(late(0))).toEqual([]);
    expect(types(late(5, 'REVIEW'))).toEqual([]);
    expect(types(facts({ project: { id: 'p1', status: 'BUILDING', dueAt: null } }))).toEqual([]);
  });

  it('إشارة واحدة على الأكثر لكل نوع', () => {
    const f = facts({
      lastActivityAt: ago(8),
      milestones: [milestone({ milestoneId: 'a', status: 'CHANGES_REQUESTED', failedReviews: 3, attemptsUsed: 3, attemptsAllowed: 5 }), milestone({ milestoneId: 'b', status: 'CHANGES_REQUESTED', failedReviews: 4, attemptsUsed: 4, attemptsAllowed: 5 })],
      missedSessions: [{ id: 's1', startAt: ago(9) }, { id: 's2', startAt: ago(8) }],
    });
    const signals = detectRisks(f, NOW);
    expect(signals.map((s) => s.type)).toEqual(['INACTIVITY', 'FAILED_ATTEMPTS', 'MISSED_SESSIONS']);
    expect(signals[1]!.dedupeKey).toBe('failed:b:4');
  });
});

describe('المتابعة ولغة الطالب', () => {
  it('موعد المتابعة الافتراضي بعد ثلاثة أيام، والتأجيل ليوم قادم خلال شهر', () => {
    expect(defaultFollowUp(NOW).toISOString()).toBe('2026-10-23T10:00:00.000Z');
    expect(followUpBlock('2026-10-20', NOW)).toBe('PAST');
    expect(followUpBlock('2026-10-21', NOW)).toBeNull();
    expect(followUpBlock('2026-12-01', NOW)).toBe('TOO_FAR');
    expect(followUpBlock('2026-13-40', NOW)).toBe('PAST');
  });

  it('رسائل الطالب بلا تسميات التعثّر ولا درجاته', () => {
    for (const type of GUIDANCE_RISK_TYPES) {
      const text = `${STUDENT_NUDGE[type].title} ${STUDENT_NUDGE[type].message}`;
      expect(text).not.toMatch(/تعثّر|خطورة|High Risk|تنبيه/);
      for (const label of Object.values(GUIDANCE_RISK_SEVERITY_LABELS)) expect(text).not.toContain(label);
    }
  });
});
