import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';
import { LearningReportsService } from '../src/modules/reports/learning-reports.service';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * تقرير رحلة التعلّم فوق PostgreSQL حقيقي.
 *
 * ## لماذا هذا الملف
 *
 * كل رقم في `LearningReportsService` يخرج من SQL خام: `LEFT JOIN LATERAL`،
 * و`count(*) FILTER`، و`percentile_cont … WITHIN GROUP`. واختبار الوحدة
 * يُحاكي `$queryRaw` فلا يرى منها حرفاً — يمرّ أخضرَ فوق استعلام لا يُصرَّف
 * أصلاً، أو يُصرَّف ويُجيب خطأً.
 *
 * والخطأ المرجَّح هنا صامت: `JOIN` عادي بدل `LEFT JOIN LATERAL` يُسقط
 * الدافعين الذين لم يبدؤوا من **المقام**، فترتفع نسبة التفعيل كلّما ساءت
 * الحقيقة. مجموعُ شيءٍ لا يختلّ، ولا شكوى عميل تكشفه — يكشفه اختبارٌ يزرع
 * دافعاً لم يفتح درساً ويسأل عن النسبة.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — يُتخطّى اختبار تقرير رحلة التعلّم.',
  );
}

const FROM = new Date('2026-08-01T00:00:00.000Z');
const TO = new Date('2026-09-01T00:00:00.000Z');
const PAID_AT = new Date('2026-08-10T08:00:00.000Z');

/** ساعات بعد الدفع يُنشأ عندها أول صفّ تقدّم — أو `null` لمن لم يبدأ. */
const BUYERS = [
  { key: 'fast', startedAfterHours: 2 },
  { key: 'edge', startedAfterHours: 47 },
  { key: 'late', startedAfterHours: 72 },
  { key: 'never', startedAfterHours: null },
] as const;

const QUERY = {
  from: FROM,
  to: TO,
  granularity: 'day' as const,
  limit: 10,
};

describeE2E('تقرير رحلة التعلّم (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let learning: LearningReportsService;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    const created = await createTestApp();
    app = created.app;
    prisma = created.prisma;
    learning = app.get(LearningReportsService);

    const course = await prisma.course.create({
      data: {
        slug: 'learning-report-course',
        title: 'معسكر التقارير',
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
      },
    });

    const module_ = await prisma.module.create({
      data: { courseId: course.id, title: 'الوحدة الأولى', order: 1 },
    });
    const lesson = await prisma.lesson.create({
      data: { moduleId: module_.id, title: 'الدرس الأول', order: 1 },
    });

    for (const buyer of BUYERS) {
      const user = await prisma.user.create({
        data: {
          email: `${buyer.key}@etra.test`,
          passwordHash: 'x',
          fullName: buyer.key,
          role: 'STUDENT',
        },
      });

      await prisma.payment.create({
        data: {
          userId: user.id,
          courseId: course.id,
          type: 'ONE_TIME',
          status: 'PAID',
          amount: 100,
          paidAt: PAID_AT,
        },
      });

      const enrollment = await prisma.enrollment.create({
        data: {
          studentId: user.id,
          courseId: course.id,
          enrolledAt: PAID_AT,
          // «fast» وحده يُكمل المعسكر — فيصير الإكمال ١ من ٣ ممّن بدأ.
          completedAt:
            buyer.key === 'fast'
              ? new Date('2026-08-20T08:00:00.000Z')
              : null,
        },
      });

      if (buyer.startedAfterHours === null) continue;

      /*
       * `createdAt` له `@default(now())`، فزرعُ لحظةٍ ماضية يحتاج كتابةً
       * صريحة — وهي مسموحة في Prisma لأن الحقل ليس `@updatedAt`.
       */
      await prisma.lessonProgress.create({
        data: {
          enrollmentId: enrollment.id,
          lessonId: lesson.id,
          studentId: user.id,
          status: 'IN_PROGRESS',
          watchedSeconds: 60,
          createdAt: new Date(
            PAID_AT.getTime() + buyer.startedAfterHours * 3_600_000,
          ),
          updatedAt: new Date(
            PAID_AT.getTime() + buyer.startedAfterHours * 3_600_000,
          ),
        },
      });
    }
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('يعدّ كل دافع في المقام ولو لم يفتح درساً', async () => {
    const report = await learning.learning(QUERY);

    // أربعة دفعوا، ثلاثة بدؤوا في وقت ما، اثنان داخل نافذة ٤٨ ساعة.
    expect(report.activation.paidLearners).toBe(4);
    expect(report.activation.startedAnyTime).toBe(3);
    expect(report.activation.activatedInWindow).toBe(2);
    expect(report.activation.activationRatePct).toBe(50);
  });

  it('يضع من بدأ عند الساعة ٤٧ داخل النافذة ومن بدأ عند ٧٢ خارجها', async () => {
    const report = await learning.learning(QUERY);

    // لو انزلق حدّ الفاصل ساعةً لصار الرقم ١ أو ٣ — وهذا ما يثبّته الطرفان.
    expect(report.activation.activatedInWindow).toBe(2);
  });

  it('يقيس الإكمال على من بدأ لا على من سجّل', async () => {
    const report = await learning.learning(QUERY);

    expect(report.completion.enrolled).toBe(4);
    expect(report.completion.started).toBe(3);
    expect(report.completion.completed).toBe(1);
    // ١ من ٣ = ٣٣٫٣٣٪ — لا ٢٥٪ (١ من ٤).
    expect(report.completion.completionRatePct).toBe(33.33);
  });

  it('يعدّ الطلاب النشطين مرّة واحدة لكلٍّ منهم', async () => {
    const report = await learning.learning(QUERY);

    expect(report.engagement.activeLearners).toBe(3);
  });

  it('يُفصِّل كل معسكر بنسبة إكماله', async () => {
    const report = await learning.learning(QUERY);

    expect(report.courses).toHaveLength(1);
    expect(report.courses[0]).toMatchObject({
      title: 'معسكر التقارير',
      enrolled: 4,
      started: 3,
      completed: 1,
      completionRatePct: 33.33,
    });
  });

  it('لا يحسب دفعاً خارج المدى', async () => {
    const report = await learning.learning({
      ...QUERY,
      from: new Date('2026-09-01T00:00:00.000Z'),
      to: new Date('2026-10-01T00:00:00.000Z'),
    });

    expect(report.activation.paidLearners).toBe(0);
    expect(report.activation.activationRatePct).toBe(0);
  });
});
