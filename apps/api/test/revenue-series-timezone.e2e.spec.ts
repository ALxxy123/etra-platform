import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';
import { ReportsService } from '../src/modules/reports/reports.service';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * توزيع `revenueSeries` على أشهر **الرياض** وأيامها.
 *
 * ## لماذا هذا الملف
 *
 * `paidAt` عموده `timestamp WITHOUT time zone` (هكذا يُسقِط Prisma نوع
 * `DateTime` على PostgreSQL)، والقيمة المخزَّنة فيه لحظةُ UTC ساذجة. فتحويلٌ
 * واحد `at time zone 'Asia/Riyadh'` يعمل بالاتجاه المعاكس: يُفسّر الساذج على
 * أنه توقيت الرياض بدل أن يحوّله إليه.
 *
 * والأثر ليس ضياع مال بل **وضعه في الخانة الخطأ**: بيعةٌ تمّت الساعة ١٢:٠٠
 * ليلاً بتوقيت الرياض تُحسب على اليوم السابق. وهي نافذة ثلاث ساعات من كل
 * يوم — أي ما يقارب ثُمن المبيعات يظهر في العمود المجاور.
 *
 * ولأن الخطأ لا يمسّ المجموع، لا يكشفه تدقيقٌ مالي ولا شكوى عميل — يكشفه
 * اختبارٌ يسأل عن الحدود بالذات.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — يُتخطّى اختبار توزيع سلسلة الإيرادات.',
  );
}

/** مبالغ أوّلية متمايزة: كل مجموع يدلّ على مكوّناته بلا لبس. */
const SEED = [
  { at: '2026-03-15T12:00:00.000Z', amount: 11, month: 'مارس' },
  { at: '2026-03-31T20:59:59.000Z', amount: 13, month: 'مارس' },
  { at: '2026-03-31T21:00:00.000Z', amount: 17, month: 'أبريل' },
  { at: '2026-03-31T22:00:00.000Z', amount: 19, month: 'أبريل' },
  { at: '2026-07-31T21:00:00.000Z', amount: 23, month: 'أغسطس' },
  { at: '2026-12-31T21:00:00.000Z', amount: 29, month: 'يناير ٢٠٢٧' },
] as const;

const TOTAL = SEED.reduce((sum, row) => sum + row.amount, 0);

const FROM = new Date('2026-03-01T00:00:00.000Z');
const TO = new Date('2027-02-01T00:00:00.000Z');

describeE2E('توزيع سلسلة الإيرادات على توقيت الرياض (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reports: ReportsService;

  /** فهرس الشهر في السلسلة: صفر = مارس ٢٠٢٦ (بداية المدى). */
  const monthIndex = {
    march: 0,
    april: 1,
    july: 4,
    august: 5,
    december: 9,
    january2027: 10,
  };

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    const created = await createTestApp();
    app = created.app;
    prisma = created.prisma;
    reports = app.get(ReportsService);

    const buyer = await prisma.user.create({
      data: {
        email: 'tz-buyer@etra.test',
        passwordHash: 'x',
        fullName: 'مشترٍ',
        role: 'STUDENT',
      },
    });
    const course = await prisma.course.create({
      data: {
        slug: 'tz-course',
        title: 'معسكر التوقيت',
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
      },
    });

    for (const row of SEED) {
      await prisma.payment.create({
        data: {
          userId: buyer.id,
          courseId: course.id,
          type: 'ONE_TIME',
          status: 'PAID',
          amount: row.amount,
          paidAt: new Date(row.at),
        },
      });
    }
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  async function monthly() {
    return reports.revenueSeries({
      from: FROM,
      to: TO,
      granularity: 'month',
    } as never);
  }

  it('لا يُضيع ريالاً — المجموع محفوظ قبل الإصلاح وبعده', async () => {
    const series = await monthly();
    const sum = series.reduce((total, row) => total + row.revenue, 0);

    expect(sum).toBe(TOTAL);
    expect(series.reduce((total, row) => total + row.orders, 0)).toBe(
      SEED.length,
    );
  });

  /** آخر لحظة في مارس بتوقيت الرياض (٢٠:٥٩:٥٩Z) تبقى في مارس. */
  it('يضع ما قبل منتصف الليل بالرياض في شهره', async () => {
    const series = await monthly();
    // 11 (منتصف الشهر) + 13 (آخر لحظة في مارس)
    expect(series[monthIndex.march]!.revenue).toBe(24);
    expect(series[monthIndex.march]!.orders).toBe(2);
  });

  /**
   * ⏰ المِحَكّ: ٢١:٠٠Z و٢٢:٠٠Z في ٣١ مارس هما ٠٠:٠٠ و٠١:٠٠ من **أبريل**
   * بتوقيت الرياض. الصيغة القديمة كانت تضعهما في مارس.
   */
  it('ينقل ما بعد منتصف الليل بالرياض إلى الشهر التالي', async () => {
    const series = await monthly();

    expect(series[monthIndex.april]!.revenue).toBe(36); // 17 + 19
    expect(series[monthIndex.april]!.orders).toBe(2);
  });

  it('يعبر حدّ يوليو/أغسطس صحيحاً', async () => {
    const series = await monthly();

    expect(series[monthIndex.july]!.revenue).toBe(0);
    expect(series[monthIndex.august]!.revenue).toBe(23);
  });

  /** حدّ السنة: ٣١ ديسمبر ٢١:٠٠Z = أول يناير ٢٠٢٧ بالرياض. */
  it('يعبر حدّ السنة إلى يناير ٢٠٢٧', async () => {
    const series = await monthly();

    expect(series[monthIndex.december]!.revenue).toBe(0);
    expect(series[monthIndex.january2027]!.revenue).toBe(29);
  });

  /** حالة عادية وسط الشهر: لا يجوز أن يمسّها الإصلاح. */
  it('لا يحرّك مبيعة في منتصف نهار عادي', async () => {
    const daily = await reports.revenueSeries({
      from: new Date('2026-03-14T00:00:00.000Z'),
      to: new Date('2026-03-18T00:00:00.000Z'),
      granularity: 'day',
    } as never);

    const withRevenue = daily.filter((row) => row.orders > 0);
    expect(withRevenue).toHaveLength(1);
    expect(withRevenue[0]!.revenue).toBe(11);
  });

  /**
   * ⚠️ الوضع الذي أضاع الإيراد كلّه أثناء تطوير هذا الإصلاح.
   *
   * `series` و`sales` طرفان يلتقيان في `left join`. وكانا خاطئَين خطأً
   * **متقابلاً** فيلتقيان على الخطأ. فلمّا صُحّح طرف `sales` وحده انكسر
   * التقابل، فسقطت الصفوف من الربط وظهر التقرير **صفراً** — وهو ضياعٌ لا
   * إزاحة، أخطر من العطل الأصلي.
   *
   * هذا الاختبار يضع البيعة في **آخر دلو** من المدى: إن انزاح طرف `series`
   * يوماً واحداً خرجت البيعة من السلسلة ولم تُحسب.
   */
  it('لا يُسقط بيعةً تقع في آخر دلو من المدى', async () => {
    const daily = await reports.revenueSeries({
      from: new Date('2026-12-25T00:00:00.000Z'),
      // نهاية المدى بعد بيعة ٣١ ديسمبر ٢١:٠٠Z — أي أول يناير بالرياض.
      to: new Date('2027-01-01T06:00:00.000Z'),
      granularity: 'day',
    } as never);

    const sum = daily.reduce((total, row) => total + row.revenue, 0);
    expect(sum).toBe(29);
    // وهي في آخر دلو لا في الذي قبله.
    expect(daily.at(-1)!.revenue).toBe(29);
  });

  /** بالتفصيل اليومي أيضاً: ٢٢:٠٠Z يقع في اليوم التالي بالرياض. */
  it('يوزّع الأيام على حدود الرياض لا حدود UTC', async () => {
    const daily = await reports.revenueSeries({
      from: new Date('2026-03-30T00:00:00.000Z'),
      to: new Date('2026-04-03T00:00:00.000Z'),
      granularity: 'day',
    } as never);

    const busy = daily.filter((row) => row.orders > 0);
    // ٣١ مارس (١٣) ثم ١ أبريل (١٧+١٩=٣٦) — لا يومٌ واحد يجمعها.
    expect(busy.map((row) => row.revenue)).toEqual([13, 36]);
  });
});
