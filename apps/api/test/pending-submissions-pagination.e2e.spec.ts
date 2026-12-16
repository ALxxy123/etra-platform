import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';
import { AssignmentsService } from '../src/modules/assignments/assignments.service';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * ترقيم طابور مراجعة المرشد على قاعدة حقيقية.
 *
 * ما لا يُثبَت إلا بقاعدة فعلية: **ثبات الترتيب بين الصفحات**. الترتيب
 * السابق كان `submittedAt` وحده، و٤٥ تسليماً بالطابع الزمني نفسه (دفعةٌ
 * آلية، أو استيراد) تُرتّبها القاعدة كما تشاء — فيقفز صفٌّ بين نداءَي الصفحة
 * الأولى والثانية فيُعرض مرّتين أو لا يُعرض أبداً. لذا تُزرع هنا **تسليمات
 * متساوية الطابع الزمني عمداً**، وهي الحالة التي لا يلتقطها اختبار وحدوي.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — يُتخطّى اختبار ترقيم طابور المراجعة.',
  );
}

/** ٤٥ تسليماً: يعطي ٣ صفحات بحجم ٢٠ وصفحةً أخيرة ناقصة. */
const TOTAL = 45;
/** منها ١٥ بالطابع الزمني نفسه بالضبط — مِحَكّ ثبات الترتيب. */
const SAME_INSTANT = 15;

describeE2E('ترقيم طابور مراجعة المرشد (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assignments: AssignmentsService;
  let mentorId: string;
  let otherMentorId: string;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    const created = await createTestApp();
    app = created.app;
    prisma = created.prisma;
    assignments = app.get(AssignmentsService);

    const mentor = await prisma.user.create({
      data: {
        email: 'queue-mentor@etra.test',
        passwordHash: 'x',
        fullName: 'مرشد الطابور',
        role: 'MENTOR',
      },
    });
    mentorId = mentor.id;
    const otherMentor = await prisma.user.create({
      data: {
        email: 'queue-other@etra.test',
        passwordHash: 'x',
        fullName: 'مرشد آخر',
        role: 'MENTOR',
      },
    });
    otherMentorId = otherMentor.id;

    const course = await prisma.course.create({
      data: {
        slug: 'queue-course',
        title: 'معسكر الطابور',
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        mentorId: mentor.id,
      },
    });
    const foreignCourse = await prisma.course.create({
      data: {
        slug: 'foreign-course',
        title: 'معسكر غيره',
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        mentorId: otherMentor.id,
      },
    });

    const assignment = await prisma.assignment.create({
      data: { courseId: course.id, title: 'المهمة الأولى' },
    });
    const foreignAssignment = await prisma.assignment.create({
      data: { courseId: foreignCourse.id, title: 'مهمة غيره' },
    });

    const sameInstant = new Date('2026-05-01T08:00:00.000Z');
    for (let index = 0; index < TOTAL; index += 1) {
      const student = await prisma.user.create({
        data: {
          email: `queue-student-${index}@etra.test`,
          passwordHash: 'x',
          fullName: `طالب ${index}`,
          role: 'STUDENT',
        },
      });
      // تسجيلٌ نشط: نطاق المرشد (1.105.0) يشترطه كما يشترطه حارس التقييم.
      await prisma.enrollment.create({
        data: { studentId: student.id, courseId: course.id },
      });
      await prisma.assignmentSubmission.create({
        data: {
          assignmentId: assignment.id,
          studentId: student.id,
          status: 'SUBMITTED',
          submittedAt:
            index < SAME_INSTANT
              ? sameInstant
              : new Date(sameInstant.getTime() + index * 60_000),
        },
      });
    }

    // ضجيج يجب ألّا يظهر: تسليم مُقيَّم، وتسليم لمرشد آخر.
    const gradedStudent = await prisma.user.create({
      data: {
        email: 'queue-graded@etra.test',
        passwordHash: 'x',
        fullName: 'طالب مُقيَّم',
        role: 'STUDENT',
      },
    });
    await prisma.enrollment.create({
      data: { studentId: gradedStudent.id, courseId: course.id },
    });
    await prisma.assignmentSubmission.create({
      data: {
        assignmentId: assignment.id,
        studentId: gradedStudent.id,
        status: 'GRADED',
        submittedAt: sameInstant,
      },
    });
    const foreignStudent = await prisma.user.create({
      data: {
        email: 'queue-foreign@etra.test',
        passwordHash: 'x',
        fullName: 'طالب غيره',
        role: 'STUDENT',
      },
    });
    await prisma.enrollment.create({
      data: { studentId: foreignStudent.id, courseId: foreignCourse.id },
    });
    await prisma.assignmentSubmission.create({
      data: {
        assignmentId: foreignAssignment.id,
        studentId: foreignStudent.id,
        status: 'SUBMITTED',
        submittedAt: sameInstant,
      },
    });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('يُعيد الصفحة الأولى بمرافقاتها كاملة', async () => {
    const page = await assignments.listPendingForMentor(mentorId, {
      page: 1,
      pageSize: 20,
    });

    expect(page.items).toHaveLength(20);
    expect(page.total).toBe(TOTAL);
    expect(page.page).toBe(1);
    expect(page.pageSize).toBe(20);
    expect(page.totalPages).toBe(3);
  });

  it('يُعيد الصفحة الثانية بعناصر مختلفة تماماً', async () => {
    const first = await assignments.listPendingForMentor(mentorId, {
      page: 1,
      pageSize: 20,
    });
    const second = await assignments.listPendingForMentor(mentorId, {
      page: 2,
      pageSize: 20,
    });

    expect(second.items).toHaveLength(20);
    expect(second.page).toBe(2);
    expect(second.total).toBe(TOTAL);

    const firstIds = new Set(first.items.map((row) => row.id));
    const overlap = second.items.filter((row) => firstIds.has(row.id));
    expect(overlap).toEqual([]);
  });

  it('يُعيد الصفحة الأخيرة ناقصة ولا يتجاوزها', async () => {
    const last = await assignments.listPendingForMentor(mentorId, {
      page: 3,
      pageSize: 20,
    });
    expect(last.items).toHaveLength(TOTAL - 40);
    expect(last.totalPages).toBe(3);

    const beyond = await assignments.listPendingForMentor(mentorId, {
      page: 4,
      pageSize: 20,
    });
    expect(beyond.items).toEqual([]);
    expect(beyond.total).toBe(TOTAL);
  });

  it('يحترم pageSize المطلوب ويعيد حساب totalPages معه', async () => {
    const page = await assignments.listPendingForMentor(mentorId, {
      page: 2,
      pageSize: 10,
    });
    expect(page.items).toHaveLength(10);
    expect(page.pageSize).toBe(10);
    expect(page.totalPages).toBe(5);

    const big = await assignments.listPendingForMentor(mentorId, {
      page: 1,
      pageSize: 100,
    });
    expect(big.items).toHaveLength(TOTAL);
    expect(big.totalPages).toBe(1);
  });

  /**
   * المِحَكّ: صفحات متجاورة تغطّي الطابور كله بلا تكرار ولا سقوط — حتى
   * و١٥ صفّاً منها بالطابع الزمني نفسه.
   */
  it('يغطّي كل الطابور بلا تكرار ولا سقوط عبر الصفحات', async () => {
    const seen: string[] = [];
    for (let page = 1; page <= 3; page += 1) {
      const result = await assignments.listPendingForMentor(mentorId, {
        page,
        pageSize: 20,
      });
      seen.push(...result.items.map((row) => row.id));
    }

    expect(seen).toHaveLength(TOTAL);
    expect(new Set(seen).size).toBe(TOTAL);
  });

  it('يعطي الترتيب نفسه في كل نداء — لا يتحرّك صفّ بين قراءتين', async () => {
    const read = async () => {
      const ids: string[] = [];
      for (let page = 1; page <= 3; page += 1) {
        const result = await assignments.listPendingForMentor(mentorId, {
          page,
          pageSize: 20,
        });
        ids.push(...result.items.map((row) => row.id));
      }
      return ids;
    };

    expect(await read()).toEqual(await read());
  });

  it('يرتّب بالأقدم أولاً كما كان', async () => {
    const all = await assignments.listPendingForMentor(mentorId, {
      page: 1,
      pageSize: 100,
    });
    const times = all.items.map((row) => row.submittedAt!.getTime());

    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  /** الصلاحية والتصفية لم تتغيّرا: لا مُقيَّم ولا تسليم مرشدٍ آخر. */
  it('لا يُدخل في الطابور تسليماً مُقيَّماً ولا تسليم مرشد آخر', async () => {
    const mine = await assignments.listPendingForMentor(mentorId, {
      page: 1,
      pageSize: 100,
    });
    expect(mine.total).toBe(TOTAL);
    expect(mine.items.every((row) => row.status === 'SUBMITTED')).toBe(true);

    const theirs = await assignments.listPendingForMentor(otherMentorId, {
      page: 1,
      pageSize: 100,
    });
    expect(theirs.total).toBe(1);
    const mineIds = new Set(mine.items.map((row) => row.id));
    expect(theirs.items.some((row) => mineIds.has(row.id))).toBe(false);
  });

  it('يُبقي شكل العنصر كما كان — الحقول التي تعرضها الشاشة', async () => {
    const page = await assignments.listPendingForMentor(mentorId, {
      page: 1,
      pageSize: 1,
    });
    const row = page.items[0] as unknown as {
      id: string;
      status: string;
      content: string | null;
      fileUrl: string | null;
      score: number | null;
      feedback: string | null;
      submittedAt: Date | null;
      assignment: { title: string };
      student: { fullName: string };
    };

    expect(row.assignment.title).toBe('المهمة الأولى');
    expect(row.student.fullName).toEqual(expect.any(String));
    expect(row).toHaveProperty('content');
    expect(row).toHaveProperty('fileUrl');
    expect(row).toHaveProperty('score');
    expect(row).toHaveProperty('feedback');
    expect(row.status).toBe('SUBMITTED');
  });

  /**
   * الحالة التي تدفع الواجهة للتراجع صفحةً: تقييم آخر عنصر في الصفحة
   * الأخيرة يجعلها فارغة بينما `total` ما زال يصفّ صفحتين.
   */
  it('يُعيد صفحة فارغة حين يُفرغها التقييم — إشارة التراجع للواجهة', async () => {
    const last = await assignments.listPendingForMentor(mentorId, {
      page: 3,
      pageSize: 20,
    });
    await prisma.assignmentSubmission.updateMany({
      where: { id: { in: last.items.map((row) => row.id) } },
      data: { status: 'GRADED' },
    });

    const after = await assignments.listPendingForMentor(mentorId, {
      page: 3,
      pageSize: 20,
    });
    expect(after.items).toEqual([]);
    expect(after.total).toBe(40);
    expect(after.totalPages).toBe(2);

    // والصفحة السابقة — وجهة التراجع — عامرة.
    const previous = await assignments.listPendingForMentor(mentorId, {
      page: 2,
      pageSize: 20,
    });
    expect(previous.items).toHaveLength(20);
  });
});
