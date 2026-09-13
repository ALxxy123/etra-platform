import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';
import { EnrollmentsService } from '../src/modules/enrollments/enrollments.service';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * `GET /enrollments/my-courses` لا يُسرّب بيانات الوصول.
 *
 * ## لماذا هذا اختبار أمني لا اختبار أداء
 *
 * `listMine` تُرجع كل تسجيلات الطالب بشرط `deletedAt: null` **بلا شرط حالة**،
 * فتشمل `CANCELLED` — وهي الحالة التي يضعها `revokeAfterRefund` بعد استرداد
 * المال (يُبقي الصفّ عمداً كي يُحفظ التقدّم). وكانت تجلب صفّ الدورة كاملاً
 * بـ`include`، وفيه `discordUrl`: **رابط الدخول للمعسكر المباشر**.
 *
 * وهذا الرابط محميّ في كل مسار آخر — `revealJoinLink` لا تكشفه إلا لمن له
 * تسجيل حيّ، و`toPublicCourse` تحجبه عن غير المشترين. فكان هذا المسار وحده
 * ثغرةً تُعطي مستردَّ ماله ما مُنع عنه صراحةً في مكان آخر.
 *
 * الإصلاح `select` دقيق بما تعرضه الشاشة فقط. والاختبار يمنع عودة الثغرة مع
 * أي `include` سخيّ لاحق.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — يُتخطّى اختبار تسريب حقول التسجيل.',
  );
}

/** ما لا يجوز أن يعبر إلى العميل في هذا المسار بأي حال. */
const FORBIDDEN_COURSE_FIELDS = [
  'discordUrl',
  'streampayProductId',
  'createdById',
] as const;

describeE2E('تسريب حقول الوصول في my-courses (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let enrollments: EnrollmentsService;
  let studentId: string;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    const created = await createTestApp();
    app = created.app;
    prisma = created.prisma;
    enrollments = app.get(EnrollmentsService);

    const student = await prisma.user.create({
      data: {
        email: 'leak-student@etra.test',
        passwordHash: 'x',
        fullName: 'طالب',
        role: 'STUDENT',
      },
    });
    studentId = student.id;

    const category = await prisma.category.create({
      data: { name: 'برمجة', slug: 'programming' },
    });

    const makeCourse = (slug: string) =>
      prisma.course.create({
        data: {
          slug,
          title: `معسكر ${slug}`,
          kind: 'BOOTCAMP',
          status: 'PUBLISHED',
          deliveryMode: 'LIVE',
          price: 500,
          level: 'BEGINNER',
          durationMinutes: 600,
          categoryId: category.id,
          // القيم الحسّاسة التي يجب ألّا تعبر.
          discordUrl: 'https://discord.gg/SECRET-JOIN-LINK',
          streampayProductId: 'prod_SECRET',
        },
      });

    const live = await makeCourse('live-camp');
    const partner = await prisma.partner.create({
      data: { slug: 'leak-partner', name: 'جهة شريكة', logoUrl: null, bio: 'نبذة لا تُعرض في البطاقة' },
    });
    await prisma.coursePartner.create({
      data: { courseId: live.id, partnerId: partner.id, type: 'PARTNERSHIP' },
    });
    const refunded = await makeCourse('refunded-camp');

    await prisma.enrollment.create({
      data: { studentId, courseId: live.id, status: 'ACTIVE' },
    });
    // من استُرد ماله: الصفّ باقٍ لحفظ التقدّم، والوصول مسحوب.
    await prisma.enrollment.create({
      data: { studentId, courseId: refunded.id, status: 'CANCELLED' },
    });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('لا يُرجع رابط الدخول لتسجيل ملغى (استُرد ماله)', async () => {
    const rows = await enrollments.listMine(studentId);
    const cancelled = rows.find((row) => row.status === 'CANCELLED');

    expect(cancelled).toBeDefined();
    const serialized = JSON.stringify(cancelled);
    expect(serialized).not.toContain('SECRET-JOIN-LINK');
    expect(serialized).not.toContain('prod_SECRET');
  });

  /**
   * التسجيل الحيّ أيضاً: رابط الدخول له مسار مخصّص (`revealJoinLink`) يفحص
   * الحياة لحظة الطلب. تسريبه في قائمةٍ تُجلب مرّة ثم تُخزَّن في المتصفّح
   * يلتفّ على ذلك الفحص.
   */
  it('لا يُرجع رابط الدخول حتى لتسجيل نشط — للقائمة مسارها المخصّص', async () => {
    const rows = await enrollments.listMine(studentId);

    expect(JSON.stringify(rows)).not.toContain('SECRET-JOIN-LINK');
  });

  it('لا يحمل أي صفّ حقلاً من حقول الوصول أصلاً', async () => {
    const rows = await enrollments.listMine(studentId);

    expect(rows.length).toBe(2);
    for (const row of rows) {
      for (const field of FORBIDDEN_COURSE_FIELDS) {
        expect(row.course).not.toHaveProperty(field);
      }
    }
  });

  /** الإصلاح أمني لا وظيفي: ما تعرضه الشاشة يبقى كما هو بالضبط. */
  it('يُبقي كل ما تقرؤه الشاشة', async () => {
    const rows = await enrollments.listMine(studentId);
    const active = rows.find((row) => row.status === 'ACTIVE')!;

    expect(active.id).toEqual(expect.any(String));
    expect(active.courseId).toEqual(expect.any(String));
    expect(active.progressPercent).toBe(0);
    expect(active.status).toBe('ACTIVE');
    expect(active.course.title).toBe('معسكر live-camp');
    expect(active.course.deliveryMode).toBe('LIVE');
    expect(active.course.level).toBe('BEGINNER');
    expect(active.course.durationMinutes).toBe(600);
    expect(active.course.category?.name).toBe('برمجة');
    // الشريك باسمه ونوعه للبطاقة — ولا نبذته: البطاقة لا تعرضها.
    expect(active.course.partners).toEqual([
      { type: 'PARTNERSHIP', partner: { name: 'جهة شريكة', logoUrl: null } },
    ]);
  });

  /** لا تُمسّ حالة التسجيل ولا يُخفى الصفّ الملغى — الهدف الحقول لا المنطق. */
  it('لا يغيّر منطق العمل: الصفّ الملغى يبقى ظاهراً بحالته', async () => {
    const rows = await enrollments.listMine(studentId);

    expect(rows.map((row) => row.status).sort()).toEqual([
      'ACTIVE',
      'CANCELLED',
    ]);
  });
});
