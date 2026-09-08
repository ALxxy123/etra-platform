import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
 * تعادل `mentorRevenue` بعد نقل التجميع إلى القاعدة.
 *
 * الدالة كانت تجلب كل دفعات المدى وتجمعها في `Map`؛ وصارت تجميعتَي `groupBy`.
 * والسؤال الوحيد الذي يهمّ في تقرير مالي: **هل الأرقام هي هي؟** فالاختبار
 * يُعيد تنفيذ الخوارزمية القديمة حرفياً هنا كمرجع، على قاعدة PostgreSQL
 * حقيقية وبيانات فيها كل الحالات الحدّية، ويقارن المُخرَجين حقلاً حقلاً.
 *
 * الحالات المزروعة عمداً:
 *   - مرشد له دورتان (يفصل «عدد الدورات المتمايزة» عن «عدد المبيعات»)
 *   - مرشد حُذف حسابه حذفاً ناعماً ⇒ «مرشد محذوف»
 *   - دفعات بلا `earningMentorId` ⇒ دلو «المنصة»
 *   - `mentorShareAmount = null` ⇒ تُعدّ صفراً
 *   - كسور عشرية تُظهر أي فرق تقريب بين جمع JS وجمع `numeric`
 *   - صفوف خارج المدى/الحالة/النوع ⇒ يجب أن تُستبعد
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — يُتخطّى اختبار تعادل تقرير المرشدين.',
  );
}

const FROM = new Date('2026-01-01T00:00:00Z');
const TO = new Date('2026-02-01T00:00:00Z');

/** الخوارزمية القديمة حرفياً — مرجع المقارنة، لا يُعاد تشكيله. */
async function legacyMentorRevenue(
  prisma: PrismaService,
  from: Date,
  to: Date,
  currentSharePct: number,
) {
  const round2 = (value: number) =>
    Math.round((value + Number.EPSILON) * 100) / 100;

  const payments = await prisma.payment.findMany({
    where: {
      status: 'PAID',
      type: 'ONE_TIME',
      courseId: { not: null },
      paidAt: { gte: from, lt: to },
    },
    select: {
      amount: true,
      mentorShareAmount: true,
      earningMentorId: true,
      courseId: true,
    },
  });
  const mentorIds = [
    ...new Set(
      payments
        .map((payment) => payment.earningMentorId)
        .filter((id): id is string => id !== null),
    ),
  ];
  const mentors = await prisma.user.findMany({
    where: { id: { in: mentorIds }, deletedAt: null },
    select: { id: true, fullName: true, email: true },
  });
  const byMentor = new Map(mentors.map((mentor) => [mentor.id, mentor]));

  const totals = new Map<
    string,
    {
      name: string;
      email: string | null;
      revenue: number;
      mentorShare: number;
      sales: number;
      courses: Set<string>;
    }
  >();

  for (const payment of payments) {
    const mentor = payment.earningMentorId
      ? byMentor.get(payment.earningMentorId)
      : undefined;
    const key = payment.earningMentorId ?? 'platform';
    const entry = totals.get(key) ?? {
      name: mentor?.fullName ?? (key === 'platform' ? 'المنصة' : 'مرشد محذوف'),
      email: mentor?.email ?? null,
      revenue: 0,
      mentorShare: 0,
      sales: 0,
      courses: new Set<string>(),
    };
    entry.revenue += Number(payment.amount);
    entry.mentorShare += Number(payment.mentorShareAmount ?? 0);
    entry.sales += 1;
    if (payment.courseId) entry.courses.add(payment.courseId);
    totals.set(key, entry);
  }

  const items = [...totals.entries()]
    .map(([mentorId, entry]) => ({
      mentorId: mentorId === 'platform' ? null : mentorId,
      name: entry.name,
      email: entry.email,
      courses: entry.courses.size,
      sales: entry.sales,
      revenue: round2(entry.revenue),
      mentorShare: round2(entry.mentorShare),
      platformShare: round2(entry.revenue - entry.mentorShare),
    }))
    .sort((a, b) => b.revenue - a.revenue);

  return {
    range: { from, to },
    mentorSharePct: currentSharePct,
    items,
    totalRevenue: round2(items.reduce((sum, row) => sum + row.revenue, 0)),
    totalMentorShare: round2(
      items.reduce((sum, row) => sum + row.mentorShare, 0),
    ),
  };
}

describeE2E('تعادل تقرير إيرادات المرشدين (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reports: ReportsService;
  let settings: SettingsService;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    const created = await createTestApp();
    app = created.app;
    prisma = created.prisma;
    reports = app.get(ReportsService);
    settings = app.get(SettingsService);

    const mentorA = await prisma.user.create({
      data: {
        email: 'mentor-a@etra.test',
        passwordHash: 'x',
        fullName: 'مرشد ألف',
        role: 'MENTOR',
      },
    });
    const mentorB = await prisma.user.create({
      data: {
        email: 'mentor-b@etra.test',
        passwordHash: 'x',
        fullName: 'مرشد باء',
        role: 'MENTOR',
      },
    });
    // محذوف حذفاً ناعماً: يجب أن يظهر باسم «مرشد محذوف» لا أن يسقط صفّه.
    const mentorGone = await prisma.user.create({
      data: {
        email: 'mentor-gone@etra.test',
        passwordHash: 'x',
        fullName: 'مرشد راحل',
        role: 'MENTOR',
        deletedAt: new Date(),
      },
    });
    const buyer = await prisma.user.create({
      data: {
        email: 'buyer@etra.test',
        passwordHash: 'x',
        fullName: 'مشترٍ',
        role: 'STUDENT',
      },
    });

    const course = async (slug: string, title: string) =>
      prisma.course.create({
        data: { slug, title, kind: 'BOOTCAMP', status: 'PUBLISHED', price: 100 },
      });
    const c1 = await course('c-1', 'معسكر واحد');
    const c2 = await course('c-2', 'معسكر اثنان');
    const c3 = await course('c-3', 'معسكر ثلاثة');

    const pay = (data: {
      courseId: string | null;
      earningMentorId: string | null;
      amount: number;
      share: number | null;
      paidAt: Date;
      status?: 'PAID' | 'REFUNDED' | 'PENDING';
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

    const inRange = new Date('2026-01-15T10:00:00Z');

    // مرشد ألف: ٣ مبيعات على دورتين ⇒ courses = 2, sales = 3
    await pay({ courseId: c1.id, earningMentorId: mentorA.id, amount: 333.33, share: 233.33, paidAt: inRange });
    await pay({ courseId: c1.id, earningMentorId: mentorA.id, amount: 333.33, share: 233.33, paidAt: inRange });
    await pay({ courseId: c2.id, earningMentorId: mentorA.id, amount: 333.34, share: 233.34, paidAt: inRange });

    // مرشد باء: بيعة واحدة، وحصّة `null` ⇒ تُعدّ صفراً
    await pay({ courseId: c3.id, earningMentorId: mentorB.id, amount: 500.55, share: null, paidAt: inRange });

    // مرشد محذوف
    await pay({ courseId: c3.id, earningMentorId: mentorGone.id, amount: 210.1, share: 147.07, paidAt: inRange });

    // بلا مرشد ⇒ دلو «المنصة»
    await pay({ courseId: c2.id, earningMentorId: null, amount: 120.25, share: null, paidAt: inRange });
    await pay({ courseId: c3.id, earningMentorId: null, amount: 80.75, share: null, paidAt: inRange });

    // ── ما يجب أن يُستبعد ──
    await pay({ courseId: c1.id, earningMentorId: mentorA.id, amount: 999, share: 999, paidAt: new Date('2025-12-31T23:59:59Z') });
    await pay({ courseId: c1.id, earningMentorId: mentorA.id, amount: 999, share: 999, paidAt: new Date('2026-02-01T00:00:01Z') });
    await pay({ courseId: c1.id, earningMentorId: mentorA.id, amount: 999, share: 999, paidAt: inRange, status: 'REFUNDED' });
    await pay({ courseId: c1.id, earningMentorId: mentorA.id, amount: 999, share: 999, paidAt: inRange, type: 'SUBSCRIPTION' });
    await pay({ courseId: null, earningMentorId: mentorA.id, amount: 999, share: 999, paidAt: inRange });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('يُنتج نفس أرقام الخوارزمية القديمة حرفاً بحرف', async () => {
    // النسبة تُقرأ من نفس مصدر الخدمة حتى لا يختلف الطرفان لسبب غير الحساب.
    const sharePct = await settings.get('finance.mentorSharePct');

    const legacy = await legacyMentorRevenue(prisma, FROM, TO, sharePct);
    const fresh = await reports.mentorRevenue({
      from: FROM,
      to: TO,
    } as never);

    expect(fresh).toEqual(legacy);
  });

  it('يفصل عدد الدورات المتمايزة عن عدد المبيعات', async () => {
    const fresh = await reports.mentorRevenue({ from: FROM, to: TO } as never);
    const alpha = fresh.items.find((row) => row.name === 'مرشد ألف');

    expect(alpha).toBeDefined();
    expect(alpha!.sales).toBe(3);
    expect(alpha!.courses).toBe(2);
    expect(alpha!.revenue).toBe(1000);
    expect(alpha!.mentorShare).toBe(700);
    expect(alpha!.platformShare).toBe(300);
  });

  it('يجمع من لا مرشد له تحت «المنصة» ويسمّي المحذوف «مرشد محذوف»', async () => {
    const fresh = await reports.mentorRevenue({ from: FROM, to: TO } as never);

    const platform = fresh.items.find((row) => row.mentorId === null);
    expect(platform?.name).toBe('المنصة');
    expect(platform?.sales).toBe(2);
    expect(platform?.courses).toBe(2);
    expect(platform?.revenue).toBe(201);

    expect(fresh.items.some((row) => row.name === 'مرشد محذوف')).toBe(true);
    // الحساب المحذوف لا يُسرَّب بريده مع الاسم البديل.
    expect(fresh.items.find((row) => row.name === 'مرشد محذوف')?.email).toBeNull();
  });

  it('يستبعد ما خرج عن المدى أو الحالة أو النوع أو بلا دورة', async () => {
    const fresh = await reports.mentorRevenue({ from: FROM, to: TO } as never);
    // مجموع ما زُرع داخل النطاق: 1000 + 500.55 + 210.1 + 201
    expect(fresh.totalRevenue).toBe(1911.65);

    /*
     * خمس دفعات مستبعدة كلّها باسم «مرشد ألف» وبقيمة ٩٩٩: خارج المدى قبله،
     * وخارجه بعده، ومستردّة، واشتراكاً، وبلا دورة. لو تسرّبت واحدة لظهر أثرها
     * في صفّه — فالصفّ نفسه هو المِحكّ لا المجموع وحده.
     */
    const alpha = fresh.items.find((row) => row.name === 'مرشد ألف');
    expect(alpha!.sales).toBe(3);
    expect(alpha!.revenue).toBe(1000);
  });

  it('يرتّب تنازلياً بالإيراد ويثبّت ترتيب المتعادلين', async () => {
    const fresh = await reports.mentorRevenue({ from: FROM, to: TO } as never);
    const revenues = fresh.items.map((row) => row.revenue);

    expect([...revenues].sort((a, b) => b - a)).toEqual(revenues);

    // نداءان متتاليان يعطيان الترتيب نفسه — لم يكن مضموناً قبل فاصل التعادل.
    const again = await reports.mentorRevenue({ from: FROM, to: TO } as never);
    expect(again.items.map((row) => row.mentorId)).toEqual(
      fresh.items.map((row) => row.mentorId),
    );
  });
});
