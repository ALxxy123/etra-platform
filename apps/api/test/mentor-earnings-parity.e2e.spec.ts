import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';
import { ReportsService } from '../src/modules/reports/reports.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * تعادل `mentorEarnings` بعد نقل الحساب إلى القاعدة وترقيم `rows`.
 *
 * تقريرٌ مالي يقرؤه المرشد ليعرف ما له. فالسؤال الوحيد: **هل الأرقام هي
 * هي؟** الخوارزمية القديمة مُعادة هنا حرفاً كمرجع، على PostgreSQL حقيقي.
 *
 * والزمن مثبَّت (`vi.setSystemTime`) لأن «الشهر الجاري» و«آخر ستة أشهر»
 * يتحرّكان مع الساعة — واختبارٌ يتغيّر معناه كل شهر اختبارٌ راعش.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — يُتخطّى اختبار تعادل أرباح المرشد.',
  );
}

/** «الآن» المثبّت: 2026-08-29 ظهراً UTC ⇒ أغسطس هو الشهر الجاري بالرياض. */
const NOW = new Date('2026-08-29T12:00:00.000Z');
const REPORT_TZ = 'Asia/Riyadh';

function reportMonthKey(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    timeZone: REPORT_TZ,
  }).formatToParts(value);
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

const round2 = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100;

/** الخوارزمية القديمة حرفاً — مرجع المقارنة، لا يُعاد تشكيله. */
async function legacyMentorEarnings(
  prisma: PrismaService,
  mentorId: string,
  currentSharePct: number,
  now: Date,
) {
  const firstSeriesMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1),
  );
  const payments = await prisma.payment.findMany({
    where: {
      status: 'PAID',
      type: 'ONE_TIME',
      paidAt: { not: null },
      earningMentorId: mentorId,
    },
    orderBy: { paidAt: 'desc' },
    select: {
      id: true,
      amount: true,
      mentorShareAmount: true,
      paidAt: true,
      user: { select: { fullName: true } },
      course: { select: { title: true } },
    },
  });

  const rows = payments
    .filter(
      (
        payment,
      ): payment is typeof payment & {
        paidAt: Date;
        course: { title: string };
      } => payment.paidAt !== null && payment.course !== null,
    )
    .map((payment) => ({
      id: payment.id,
      studentName: payment.user.fullName,
      courseTitle: payment.course.title,
      grossAmount: Number(payment.amount),
      shareAmount: Number(payment.mentorShareAmount ?? 0),
      paidAt: payment.paidAt.toISOString(),
    }));

  const series = Array.from({ length: 6 }, (_, index) => {
    const month = new Date(
      Date.UTC(
        firstSeriesMonth.getUTCFullYear(),
        firstSeriesMonth.getUTCMonth() + index,
        1,
      ),
    );
    const key = reportMonthKey(month);
    return {
      month: new Intl.DateTimeFormat('ar-SA', {
        month: 'short',
        timeZone: REPORT_TZ,
      }).format(month),
      value: round2(
        rows
          .filter((row) => reportMonthKey(new Date(row.paidAt)) === key)
          .reduce((sum, row) => sum + row.shareAmount, 0),
      ),
    };
  });

  const currentMonth = reportMonthKey(now);
  return {
    monthAmount: round2(
      rows
        .filter((row) => reportMonthKey(new Date(row.paidAt)) === currentMonth)
        .reduce((sum, row) => sum + row.shareAmount, 0),
    ),
    totalAmount: round2(rows.reduce((sum, row) => sum + row.shareAmount, 0)),
    sharePct: currentSharePct,
    series,
    rows,
  };
}

describeE2E('تعادل أرباح المرشد (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reports: ReportsService;
  let settings: SettingsService;
  let mentorId = '';
  let otherMentorId = '';

  /** يجمع كل صفحات `rows` من النسخة الجديدة. */
  async function allRows(pageSize = 20) {
    const collected: Array<{ id: string }> = [];
    let page = 1;
    let totalPages = 1;
    do {
      const result = await reports.mentorEarnings(mentorId, { page, pageSize });
      collected.push(...result.rows);
      totalPages = result.totalPages;
      page += 1;
    } while (page <= totalPages);
    return collected;
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    const created = await createTestApp();
    app = created.app;
    prisma = created.prisma;
    reports = app.get(ReportsService);
    settings = app.get(SettingsService);

    const makeUser = (email: string, fullName: string, role: 'MENTOR' | 'STUDENT') =>
      prisma.user.create({
        data: { email, passwordHash: 'x', fullName, role },
      });

    const mentor = await makeUser('earn-mentor@etra.test', 'مرشد الأرباح', 'MENTOR');
    mentorId = mentor.id;
    const other = await makeUser('earn-other@etra.test', 'مرشد آخر', 'MENTOR');
    otherMentorId = other.id;
    const buyer = await makeUser('earn-buyer@etra.test', 'مشترٍ', 'STUDENT');

    const makeCourse = (slug: string, title: string) =>
      prisma.course.create({
        data: { slug, title, kind: 'BOOTCAMP', status: 'PUBLISHED', price: 100 },
      });
    const c1 = await makeCourse('earn-c1', 'معسكر واحد');
    const c2 = await makeCourse('earn-c2', 'معسكر اثنان');

    const pay = (data: {
      courseId: string | null;
      earningMentorId: string | null;
      amount: number;
      share: number | null;
      paidAt: Date | null;
      status?: 'PAID' | 'REFUNDED' | 'PENDING' | 'FAILED';
      type?: 'ONE_TIME' | 'SUBSCRIPTION';
    }) =>
      prisma.payment.create({
        data: {
          userId: buyer.id,
          type: data.type ?? 'ONE_TIME',
          status: data.status ?? 'PAID',
          amount: data.amount,
          courseId: data.courseId,
          earningMentorId: data.earningMentorId,
          mentorShareAmount: data.share,
          paidAt: data.paidAt,
        },
      });

    /*
     * ٥٣ دفعة صالحة موزّعة على ستة أشهر — تعطي ٣ صفحات بحجم ٢٠، وتغطّي
     * حدود منتصف الليل بتوقيت الرياض.
     */
    const boundaries = [
      // آخر لحظة في يوليو بتوقيت الرياض (20:59:59Z في ٣١ يوليو)
      new Date('2026-07-31T20:59:59.000Z'),
      // أول لحظة في أغسطس بتوقيت الرياض (21:00:00Z في ٣١ يوليو)
      new Date('2026-07-31T21:00:00.000Z'),
      // مثال المستخدم: 22:00Z في ٣١ مارس ⇒ أبريل بالرياض
      new Date('2026-03-31T22:00:00.000Z'),
      // آخر لحظة في مارس بتوقيت الرياض
      new Date('2026-03-31T20:59:59.000Z'),
    ];
    for (const [index, paidAt] of boundaries.entries()) {
      await pay({
        courseId: index % 2 ? c1.id : c2.id,
        earningMentorId: mentor.id,
        amount: 300.33,
        share: 210.23,
        paidAt,
      });
    }

    /*
     * بقيّة الدفعات موزّعة على الأشهر الستة بقيم عشرية مختلفة.
     * المجموع المقصود ٥٣ صفاً صالحاً: ٤ حدّية + ٤٨ هنا + دفعة ٢٠٢٥ القديمة.
     */
    for (let index = 0; index < 53 - boundaries.length - 1; index += 1) {
      const monthOffset = index % 6; // 0..5 ⇒ مارس..أغسطس
      const paidAt = new Date(
        Date.UTC(2026, 2 + monthOffset, 10 + (index % 15), 9, 0, 0),
      );
      await pay({
        courseId: index % 2 ? c1.id : c2.id,
        earningMentorId: mentor.id,
        amount: 100 + index * 0.37,
        // حصص `null` متناثرة: يجب أن تُعدّ صفراً لا أن تُسقط الصفّ
        share: index % 7 === 0 ? null : 70.11 + index * 0.13,
        paidAt,
      });
    }

    // ── ما يجب أن يُستبعد ──
    await pay({ courseId: c1.id, earningMentorId: mentor.id, amount: 999, share: 999, paidAt: NOW, status: 'REFUNDED' });
    await pay({ courseId: c1.id, earningMentorId: mentor.id, amount: 999, share: 999, paidAt: NOW, status: 'PENDING' });
    await pay({ courseId: c1.id, earningMentorId: mentor.id, amount: 999, share: 999, paidAt: NOW, status: 'FAILED' });
    await pay({ courseId: c1.id, earningMentorId: mentor.id, amount: 999, share: 999, paidAt: NOW, type: 'SUBSCRIPTION' });
    await pay({ courseId: null, earningMentorId: mentor.id, amount: 999, share: 999, paidAt: NOW });
    await pay({ courseId: c1.id, earningMentorId: mentor.id, amount: 999, share: 999, paidAt: null });
    await pay({ courseId: c1.id, earningMentorId: other.id, amount: 999, share: 999, paidAt: NOW });
    // أقدم من نافذة المنحنى: يدخل الإجمالي ولا يدخل الأشهر الستة
    await pay({ courseId: c1.id, earningMentorId: mentor.id, amount: 50, share: 25.5, paidAt: new Date('2025-01-15T09:00:00.000Z') });
  }, 240_000);

  afterAll(async () => {
    vi.useRealTimers();
    await app?.close();
  });

  it('يطابق الأرقام العلوية للخوارزمية القديمة حرفاً', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const sharePct = await settings.get('finance.mentorSharePct');
    const legacy = await legacyMentorEarnings(prisma, mentorId, sharePct, NOW);
    const fresh = await reports.mentorEarnings(mentorId, {
      page: 1,
      pageSize: 20,
    });

    expect(fresh.totalAmount).toBe(legacy.totalAmount);
    expect(fresh.monthAmount).toBe(legacy.monthAmount);
    expect(fresh.series).toEqual(legacy.series);
    expect(fresh.sharePct).toBe(legacy.sharePct);
    vi.useRealTimers();
  });

  /**
   * المحتوى مطابق صفّاً صفّاً. والمقارنة بعد الفرز بالمعرّف عمداً:
   *
   * الترتيب القديم `{ paidAt: 'desc' }` وحده، وفي البيانات دفعات تتشارك
   * الطابع الزمني نفسه — فترتيبها كان يقرّره PostgreSQL بلا ضمان ويتبدّل بين
   * نداءين. فمقارنة التسلسل به تقارن بمرجعٍ غير ثابت أصلاً. الترتيب الجديد
   * `[paidAt desc, id desc]` كلّي، وثباته يُثبَت في الاختبار الذي يليه.
   */
  it('يطابق rows كاملةً بعد جمع كل الصفحات — نفس المحتوى تماماً', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const sharePct = await settings.get('finance.mentorSharePct');
    const legacy = await legacyMentorEarnings(prisma, mentorId, sharePct, NOW);
    const collected = await allRows(20);

    const byId = <T extends { id: string }>(rows: T[]) =>
      [...rows].sort((a, b) => a.id.localeCompare(b.id));

    expect(collected).toHaveLength(legacy.rows.length);
    expect(byId(collected)).toEqual(byId(legacy.rows));
    vi.useRealTimers();
  });

  it('يرتّب rows بالأحدث أولاً ترتيباً كلّياً لا يتبدّل', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const collected = await allRows(20);

    // غير متزايد بالتاريخ — الاتجاه القديم نفسه.
    const times = collected.map((row) => Date.parse(row.paidAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    // وعند تساوي التاريخ: المعرّف تنازلياً — فاصل تعادل يجعل الترتيب كلّياً.
    for (let index = 1; index < collected.length; index += 1) {
      const previous = collected[index - 1]!;
      const current = collected[index]!;
      if (previous.paidAt === current.paidAt) {
        expect(previous.id > current.id).toBe(true);
      }
    }
    vi.useRealTimers();
  });

  it('لا يكرّر صفّاً ولا يُسقطه عبر الصفحات', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const collected = await allRows(20);
    const ids = collected.map((row) => row.id);

    expect(new Set(ids).size).toBe(ids.length);

    // وبحجم صفحة مختلف: النتيجة نفسها مجموعةً وترتيباً.
    const bySeven = await allRows(7);
    expect(bySeven.map((row) => row.id)).toEqual(ids);
    vi.useRealTimers();
  });

  it('٥٣ صفاً بحجم ٢٠ ⇒ ٣ صفحات ومرافقات صحيحة', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const first = await reports.mentorEarnings(mentorId, {
      page: 1,
      pageSize: 20,
    });
    expect(first.total).toBe(53);
    expect(first.totalPages).toBe(3);
    expect(first.rows).toHaveLength(20);

    const last = await reports.mentorEarnings(mentorId, {
      page: 3,
      pageSize: 20,
    });
    expect(last.rows).toHaveLength(13);
    vi.useRealTimers();
  });

  /** ⏰ الحدّ الذي طلبه المستخدم صراحةً. */
  it('يحسب 2026-03-31T22:00:00Z في أبريل بتوقيت الرياض', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const fresh = await reports.mentorEarnings(mentorId, {
      page: 1,
      pageSize: 100,
    });

    const boundaryRow = fresh.rows.find(
      (row) => row.paidAt === '2026-03-31T22:00:00.000Z',
    );
    expect(boundaryRow).toBeDefined();

    // أشهر المنحنى: مارس..أغسطس. الفهرس ١ هو أبريل.
    const april = fresh.series[1]!;
    const march = fresh.series[0]!;
    // الصفّ الحدّي (210.23) يجب أن يقع في أبريل لا مارس.
    const legacySharePct = await settings.get('finance.mentorSharePct');
    const legacy = await legacyMentorEarnings(
      prisma,
      mentorId,
      legacySharePct,
      NOW,
    );
    expect(april.value).toBe(legacy.series[1]!.value);
    expect(march.value).toBe(legacy.series[0]!.value);
    vi.useRealTimers();
  });

  it('يفصل آخر لحظة قبل الشهر عن أوّل لحظة منه', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const fresh = await reports.mentorEarnings(mentorId, {
      page: 1,
      pageSize: 100,
    });

    // 20:59:59Z في ٣١ يوليو = 23:59:59 يوليو بالرياض ⇒ يوليو (الفهرس ٤)
    // 21:00:00Z في ٣١ يوليو = 00:00:00 أغسطس بالرياض ⇒ أغسطس (الفهرس ٥)
    expect(fresh.rows.some((r) => r.paidAt === '2026-07-31T20:59:59.000Z')).toBe(true);
    expect(fresh.rows.some((r) => r.paidAt === '2026-07-31T21:00:00.000Z')).toBe(true);

    const sharePct = await settings.get('finance.mentorSharePct');
    const legacy = await legacyMentorEarnings(prisma, mentorId, sharePct, NOW);
    expect(fresh.series[4]!.value).toBe(legacy.series[4]!.value);
    expect(fresh.series[5]!.value).toBe(legacy.series[5]!.value);
    vi.useRealTimers();
  });

  it('يشمل الإجمالي ما قبل نافذة الأشهر الستة، والمنحنى لا يشمله', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const fresh = await reports.mentorEarnings(mentorId, {
      page: 1,
      pageSize: 20,
    });

    const seriesSum = round2(
      fresh.series.reduce((sum, entry) => sum + entry.value, 0),
    );
    // الدفعة القديمة (25.5) خارج المنحنى وداخل الإجمالي.
    expect(fresh.totalAmount).toBeGreaterThan(seriesSum);
    expect(round2(fresh.totalAmount - seriesSum)).toBe(25.5);
    vi.useRealTimers();
  });

  it('لا يرى مرشد أرباح غيره', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const theirs = await reports.mentorEarnings(otherMentorId, {
      page: 1,
      pageSize: 20,
    });
    expect(theirs.total).toBe(1);
    expect(theirs.totalAmount).toBe(999);
    vi.useRealTimers();
  });
});
