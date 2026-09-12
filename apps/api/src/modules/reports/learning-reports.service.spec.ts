import { describe, expect, it, vi } from 'vitest';
import { LearningReportsService } from './learning-reports.service';

const FROM = new Date('2026-08-01T00:00:00.000Z');
const TO = new Date('2026-09-01T00:00:00.000Z');

type RawShape = {
  activation?: { paid: number; started: number; activated: number };
  cohort?: { enrolled: number; started: number; completed: number };
  learners?: number;
  review?: {
    reviewed: number;
    medianSeconds: number | null;
    p90Seconds: number | null;
  };
  courses?: unknown[];
};

/**
 * الاستعلامات الخام تُميَّز بنصّها لا بترتيب النداء: `Promise.all` لا يضمن
 * ترتيباً، واختبارٌ يعتمد عليه يمرّ اليوم ويسقط بإعادة ترتيب غير ضارّة.
 */
function build(raw: RawShape = {}, counts: Record<string, number> = {}) {
  const $queryRaw = vi.fn((strings: TemplateStringsArray) => {
    const sql = strings.join(' ');
    if (sql.includes('FROM payments p')) {
      return Promise.resolve([
        raw.activation ?? { paid: 0, started: 0, activated: 0 },
      ]);
    }
    if (sql.includes('count(DISTINCT lp."studentId")')) {
      return Promise.resolve([{ learners: raw.learners ?? 0 }]);
    }
    if (sql.includes('percentile_cont')) {
      return Promise.resolve([
        raw.review ?? { reviewed: 0, medianSeconds: null, p90Seconds: null },
      ]);
    }
    if (sql.includes('JOIN courses c')) {
      return Promise.resolve(raw.courses ?? []);
    }
    return Promise.resolve([
      raw.cohort ?? { enrolled: 0, started: 0, completed: 0 },
    ]);
  });

  const count = (key: string) =>
    vi.fn().mockResolvedValue(counts[key] ?? 0);

  const prisma = {
    $queryRaw,
    lessonProgress: { count: count('lessonsCompleted') },
    certificate: { count: count('certificates') },
    liveSession: { count: count('sessionsHeld') },
    sessionParticipant: {
      count: vi
        .fn()
        .mockResolvedValueOnce(counts.seatsEligible ?? 0)
        .mockResolvedValueOnce(counts.seatsAttended ?? 0),
    },
    assignmentSubmission: {
      count: count('pending'),
      findFirst: vi.fn().mockResolvedValue(
        counts.oldestPendingHours
          ? {
              submittedAt: new Date(
                TO.getTime() - counts.oldestPendingHours * 3_600_000,
              ),
            }
          : null,
      ),
    },
  };

  return {
    prisma,
    service: new LearningReportsService(prisma as never),
  };
}

const QUERY = { from: FROM, to: TO, granularity: 'day' as const, limit: 10 };

describe('LearningReportsService.learning', () => {
  it('يحسب نسبة التفعيل من كل من دفع لا من الذين بدؤوا', async () => {
    const { service } = build({
      activation: { paid: 40, started: 30, activated: 10 },
    });

    const result = await service.learning(QUERY);

    // ١٠ من ٤٠ = ٢٥٪. لو قُسمت على ٣٠ (من بدأ) لصارت ٣٣٪ — وهو تجميل
    // يُخفي أن ربع الدافعين لم يفتحوا شيئاً أصلاً.
    expect(result.activation.activationRatePct).toBe(25);
    expect(result.activation.paidLearners).toBe(40);
    expect(result.activation.windowHours).toBe(48);
  });

  it('يقيس الإكمال على من بدأ لا على من سجّل', async () => {
    const { service } = build({
      cohort: { enrolled: 100, started: 50, completed: 20 },
    });

    const result = await service.learning(QUERY);

    expect(result.completion.completionRatePct).toBe(40);
    expect(result.completion.enrolled).toBe(100);
  });

  it('يعيد صفراً لا قسمةً على صفر حين لا مقام', async () => {
    const { service } = build();

    const result = await service.learning(QUERY);

    expect(result.activation.activationRatePct).toBe(0);
    expect(result.completion.completionRatePct).toBe(0);
    expect(result.attendance.attendanceRatePct).toBe(0);
  });

  it('يحوّل زمن المراجعة إلى ساعات ويبقي الفارغ فارغاً', async () => {
    const { service } = build({
      review: { reviewed: 12, medianSeconds: 5400, p90Seconds: null },
    });

    const result = await service.learning(QUERY);

    expect(result.review.medianHours).toBe(1.5);
    // لا مئين تسعين حين لا بيانات كافية — صفر هنا كان يُقرأ «فوري».
    expect(result.review.p90Hours).toBeNull();
    expect(result.review.reviewed).toBe(12);
  });

  it('يحسب عمر أقدم تسليم منتظر بالساعات', async () => {
    const { service } = build({}, { oldestPendingHours: 72, pending: 5 });

    const result = await service.learning(QUERY);

    expect(result.review.oldestPendingHours).toBe(72);
    expect(result.review.pending).toBe(5);
  });

  it('لا يدّعي انتظاراً حين لا تسليم معلّق', async () => {
    const { service } = build();

    const result = await service.learning(QUERY);

    expect(result.review.oldestPendingHours).toBeNull();
  });

  it('يحسب نسبة الحضور من المقاعد المؤهَّلة', async () => {
    const { service } = build(
      {},
      { sessionsHeld: 8, seatsEligible: 80, seatsAttended: 60 },
    );

    const result = await service.learning(QUERY);

    expect(result.attendance.attendanceRatePct).toBe(75);
    expect(result.attendance.sessionsHeld).toBe(8);
  });

  it('يلحق نسبة إكمال بكل معسكر في التفصيل', async () => {
    const { service } = build({
      courses: [
        {
          courseId: 'c-1',
          title: 'معسكر الواجهات',
          slug: 'frontend',
          enrolled: 30,
          started: 20,
          completed: 5,
        },
      ],
    });

    const result = await service.learning(QUERY);

    expect(result.courses[0]).toMatchObject({
      title: 'معسكر الواجهات',
      completionRatePct: 25,
    });
  });

  it('يستبعد الجلسات الملغاة من مقام الحضور', async () => {
    const { prisma, service } = build();

    await service.learning(QUERY);

    const [args] = prisma.sessionParticipant.count.mock.calls[0]!;
    expect(args.where.session.status).toEqual({ not: 'CANCELLED' });
    expect(args.where.session.deletedAt).toBeNull();
  });

  it('لا يقصر التسليمات المعلّقة على المدى المعروض', async () => {
    const { prisma, service } = build();

    await service.learning(QUERY);

    const [args] = prisma.assignmentSubmission.count.mock.calls[0]!;
    expect(args.where.reviewedAt).toBeNull();
    expect(args.where.submittedAt).toEqual({ not: null });
  });
});
