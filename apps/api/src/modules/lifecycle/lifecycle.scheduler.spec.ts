import { describe, expect, it, vi } from 'vitest';
import { DAY, HOUR } from './lifecycle.rules';
import { enrollmentIntents, LifecycleScheduler } from './lifecycle.scheduler';

const NOW = new Date('2026-09-10T09:00:00.000Z');
const at = (ms: number) => new Date(NOW.getTime() + ms);

function enrollment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'enrollment-1',
    studentId: 'student-1',
    courseId: 'course-1',
    mentorId: 'mentor-1',
    status: 'ACTIVE',
    enrolledAt: at(-20 * DAY),
    accessStartsAt: at(-20 * DAY),
    expiresAt: at(40 * DAY),
    progressPercent: 30,
    course: { title: 'معسكر الويب', deliveryMode: 'RECORDED', startsAt: null },
    ...overrides,
  } as Parameters<typeof enrollmentIntents>[0];
}

function course(overrides: Record<string, unknown> = {}) {
  return {
    lessonCount: 5,
    hadSessions: false,
    assignments: [],
    upcoming: [],
    replays: [],
    ...overrides,
  } as Parameters<typeof enrollmentIntents>[1];
}

const kinds = (intents: ReturnType<typeof enrollmentIntents>) => intents.map((i) => i.kind);

it('keeps welcome pending after an outbox failure and recovers it on the next discovery', async () => {
  const row = enrollment({ welcomePending: true });
  const updateMany = vi.fn().mockImplementation(async () => { row.welcomePending = false; return { count: 1 }; });
  const empty = () => vi.fn().mockResolvedValue([]);
  const prisma = {
    enrollment: { findMany: vi.fn().mockResolvedValue([row]), updateMany },
    module: { findMany: empty() }, assignment: { findMany: empty() },
    liveSession: { findMany: empty(), groupBy: empty() },
    lessonProgress: { groupBy: empty() }, assignmentSubmission: { findMany: empty() },
    sessionParticipant: { findMany: empty() }, supportMessage: { findMany: empty() },
    payment: { findMany: empty() },
  };
  const saved = new Set<string>();
  const enqueueMany = vi.fn().mockRejectedValueOnce(new Error('outbox unavailable')).mockImplementation(async (intents) => {
    let created = 0;
    for (const intent of intents) if (!saved.has(intent.dedupeKey)) { saved.add(intent.dedupeKey); created++; }
    return created;
  });
  const scheduler = new LifecycleScheduler(prisma as never, {
    mode: 'live', launchedAt: vi.fn().mockResolvedValue(NOW), enqueueMany,
  } as never);
  // Before the daily alert hour, so this exercises only enrollment/event discovery.
  const morning = new Date('2026-09-10T05:00:00Z');
  await scheduler.discover(morning);
  expect(row.welcomePending).toBe(true);
  expect(updateMany).not.toHaveBeenCalled();
  await scheduler.discover(morning);
  expect(row.welcomePending).toBe(false);
  expect(saved.size).toBe(1);
  await scheduler.discover(morning);
  expect(saved.size).toBe(1);
});

describe('enrollmentIntents', () => {
  it('recovers a recent welcome before a future live start with the original dedupe key', () => {
    const e = enrollment({ welcomePending: true, enrolledAt: at(-20 * DAY), accessStartsAt: at(DAY), course: { title: 'Live', deliveryMode: 'LIVE', startsAt: at(DAY) } });
    const intents = enrollmentIntents(e, course(), null, new Set(), NOW, null);
    expect(intents).toContainEqual(expect.objectContaining({ kind: 'welcome', dedupeKey: `welcome:${e.id}:${e.expiresAt!.toISOString()}` }));
    expect(enrollmentIntents({ ...e, welcomePending: false }, course(), null, new Set(), NOW, null)).toEqual([]);
  });
  it('يذكّر بالانتهاء ويحمل تاريخه في المفتاح والبيانات', () => {
    const expiresAt = at(7 * DAY);
    const [intent] = enrollmentIntents(enrollment({ expiresAt }), course(), at(-HOUR), new Set(), NOW, null);
    expect(intent).toMatchObject({
      kind: 'expiry_7',
      enrollmentId: 'enrollment-1',
      dedupeKey: `expiry_7:enrollment-1:${expiresAt.toISOString()}`,
      data: { expiresAt: expiresAt.toISOString(), courseTitle: 'معسكر الويب' },
    });
  });

  it('المنتهي لا يتلقى إلا رسالة الانتهاء', () => {
    const intents = enrollmentIntents(
      enrollment({ expiresAt: at(-HOUR) }),
      course({ assignments: [{ id: 'a', title: 'م', dueAt: at(DAY), isRequired: true }] }),
      null,
      new Set(),
      NOW,
      null,
    );
    expect(kinds(intents)).toEqual(['expired']);
  });

  it('التسجيل القديم بلا مدة لا يتلقى تذكيرات انتهاء', () => {
    const intents = enrollmentIntents(enrollment({ expiresAt: null }), course(), at(-HOUR), new Set(), NOW, null);
    expect(intents).toEqual([]);
  });

  it('متابعة الخمول مفتاحها آخر نشاط — عودة الطالب تبدأ سلسلة جديدة', () => {
    const activity = at(-5 * DAY);
    const [intent] = enrollmentIntents(enrollment(), course(), activity, new Set(), NOW, null);
    expect(intent).toMatchObject({
      kind: 'inactive_5',
      dedupeKey: `inactive_5:enrollment-1:${activity.toISOString()}`,
      data: { activityAt: activity.toISOString() },
    });
  });

  it('لا يُتّهم بالتوقف من لا يملك ما يتعلّمه، أو أكمل، أو اقترب انتهاؤه', () => {
    const idle = at(-5 * DAY);
    expect(enrollmentIntents(enrollment(), course({ lessonCount: 0 }), idle, new Set(), NOW, null)).toEqual([]);
    expect(
      enrollmentIntents(enrollment({ status: 'COMPLETED', progressPercent: 100 }), course(), idle, new Set(), NOW, null),
    ).toEqual([]);
    expect(kinds(enrollmentIntents(enrollment({ expiresAt: at(10 * DAY) }), course(), idle, new Set(), NOW, null))).toEqual([
      'expiry_14',
    ]);
  });

  it('المعسكر المباشر الذي لم يبدأ لا يستحق إلا رسائل الوصول', () => {
    const intents = enrollmentIntents(
      enrollment({ course: { title: 'م', deliveryMode: 'LIVE', startsAt: at(3 * DAY) } }),
      course(),
      null,
      new Set(),
      NOW,
      null,
    );
    expect(intents).toEqual([]);
  });

  it('لا يذكّر بمهمة مسلَّمة، ويذكّر بغيرها', () => {
    const assignments = [
      { id: 'done', title: 'مسلّمة', dueAt: at(DAY), isRequired: true },
      { id: 'open', title: 'مفتوحة', dueAt: at(DAY), isRequired: false },
    ];
    const intents = enrollmentIntents(
      enrollment(),
      course({ assignments }),
      at(-HOUR),
      new Set(['done:student-1']),
      NOW,
      null,
    );
    expect(intents.map((i) => i.data?.assignmentId)).toEqual(['open']);
    expect(intents[0]!.kind).toBe('assignment_due');
  });

  it('تذكير الجلسة للمشاركين وحدهم، والتعويض لمن لم يُسجَّل حضوره', () => {
    const intents = enrollmentIntents(
      enrollment(),
      course({
        upcoming: [
          { id: 's1', title: 'جلسة', startAt: at(5 * HOUR), participants: new Set(['student-1']) },
          { id: 's2', title: 'فردية لغيره', startAt: at(5 * HOUR), participants: new Set(['other']) },
        ],
        replays: [
          { id: 'r1', title: 'فاتته', missed: new Set(['student-1']) },
          { id: 'r2', title: 'حضرها', missed: new Set() },
        ],
      }),
      at(-HOUR),
      new Set(),
      NOW,
      null,
    );
    expect(intents.map((i) => `${i.kind}:${i.data?.sessionId}`)).toEqual([
      'session_reminder:s1',
      'session_replay:r1',
    ]);
  });

  it('يجمع الملخص الأسبوعي وإحصاء المرشد يوم الملخص', () => {
    const digest = { students: new Map(), mentors: new Map() };
    enrollmentIntents(enrollment(), course(), at(-8 * DAY), new Set(), NOW, digest);
    expect(digest.students.get('student-1')).toEqual([
      { title: 'معسكر الويب', progressPercent: 30, expiresAt: at(40 * DAY).toISOString() },
    ]);
    const mentor = digest.mentors.get('mentor-1');
    expect(mentor.students.has('student-1')).toBe(true);
    expect(mentor.inactive.has('student-1')).toBe(true);
    // عدد التسليمات المنتظرة يُحسب من النطاق الموحّد (loadMentorReviewScope) لا من تسجيلات الملخّص.
  });
});
