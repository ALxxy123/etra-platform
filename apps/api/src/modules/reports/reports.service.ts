import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  MentorEarningsQuery,
  MentorPayoutsQuery,
  MentorSalesQuery,
  ReportRangeQuery,
  TopCoursesQuery,
} from "@etra/validators";
import { PrismaService } from "../../database/prisma/prisma.service";
import { SettingsService } from "../settings/settings.service";

/**
 * المنطقة الزمنية المرجعية للتقارير. أعمدة التاريخ تُخزَّن UTC، فيوم المبيعات
 * بلا تحويل ينتهي الساعة 3 فجراً بتوقيت الرياض — تقرير «مبيعات اليوم» يصير خاطئاً.
 */
const REPORT_TZ = "Asia/Riyadh";

/** النافذة الافتراضية عند غياب التواريخ: آخر 30 يوماً. */
const DEFAULT_RANGE_DAYS = 30;

type Bucket = { bucket: Date; revenue: number; orders: number };

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** لوحة مؤشرات واحدة تغطي الفترة المطلوبة مع مقارنة بالفترة السابقة. */
  async overview(query: ReportRangeQuery) {
    const { from, to } = resolveRange(query);
    const span = to.getTime() - from.getTime();
    const prevFrom = new Date(from.getTime() - span);

    const [current, previous, refunds, statusCounts, newCustomers] =
      await Promise.all([
        this.sumPaid(from, to),
        this.sumPaid(prevFrom, from),
        this.prisma.payment.aggregate({
          where: { status: "REFUNDED", refundedAt: { gte: from, lt: to } },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.payment.groupBy({
          by: ["status"],
          where: { createdAt: { gte: from, lt: to } },
          _count: { _all: true },
        }),
        this.prisma.user.count({
          where: { createdAt: { gte: from, lt: to }, deletedAt: null },
        }),
      ]);

    const counts = Object.fromEntries(
      statusCounts.map((row) => [row.status, row._count._all]),
    ) as Record<string, number>;
    /*
     * التعريف نفسه في صفحة المعاملات (`completionRate` في transactionsModel):
     * المستردّة **اكتمل دفعها** ثم رُدّت، فهي في البسط والمقام معاً. كان هذا
     * التقرير يُسقطها من الاثنين فتختلف «نسبة إتمام الدفع» بين الصفحتين للمدى
     * نفسه.
     */
    const completed = (counts.PAID ?? 0) + (counts.REFUNDED ?? 0);
    const attempted =
      completed + (counts.PENDING ?? 0) + (counts.FAILED ?? 0);

    return {
      range: { from, to },
      revenue: current.revenue,
      orders: current.orders,
      averageOrderValue: current.orders
        ? round2(current.revenue / current.orders)
        : 0,
      discountGiven: current.discount,
      refundedAmount: Number(refunds._sum.amount ?? 0),
      refundedCount: refunds._count,
      newCustomers,
      previous: { revenue: previous.revenue, orders: previous.orders },
      revenueChangePct: pctChange(previous.revenue, current.revenue),
      ordersChangePct: pctChange(previous.orders, current.orders),
      /** نسبة العمليات التي وصلت للدفع من كل ما بُدئ في الفترة */
      conversionRatePct: attempted
        ? round2((completed / attempted) * 100)
        : 0,
      paymentStatusCounts: {
        paid: counts.PAID ?? 0,
        pending: counts.PENDING ?? 0,
        failed: counts.FAILED ?? 0,
        refunded: counts.REFUNDED ?? 0,
      },
    };
  }

  /**
   * سلسلة إيرادات مكتملة الفجوات: كل فترة في المدى تظهر ولو بصفر، وإلا
   * رسم الخط قفز فوق الأيام الفارغة وأوحى باستمرار مبيعات لم تحدث.
   */
  async revenueSeries(query: ReportRangeQuery): Promise<Bucket[]> {
    const { from, to } = resolveRange(query);
    const unit = query.granularity;

    // `unit` من enum مغلق في المخطط، لكنه يُحقن في SQL كثابت لا كمعامل،
    // فنمرّره عبر Prisma.raw بعد تقييده بقائمة بيضاء صريحة.
    //
    /*
     * ⚠️ **كل قيمة زمنية هنا لحظةُ UTC ساذجة، فكلٌّ منها يلزمها تحويلان.**
     *
     * الطرفان اللذان يجب أن يلتقيا في `left join` أدناه:
     *
     *   • `${from}`/`${to}`: معاملان مربوطان يصلان PostgreSQL **نصّاً ساذجاً
     *     بتوقيت UTC** (هكذا يُسلسِل سائق pg كائن `Date`). و`::timestamptz`
     *     يُفسّر ذلك النصّ بـ`TimeZone` **جلسة القاعدة** لا بـUTC — فيصير
     *     `22:36` لحظةَ `22:36+03` على خادمٍ منطقته الرياض، وهي غير اللحظة
     *     المقصودة بثلاث ساعات.
     *
     *   • `"paidAt"`: عموده `timestamp WITHOUT time zone` (هكذا يُسقِط Prisma
     *     نوع `DateTime` على PostgreSQL) ويحمل لحظةَ UTC ساذجة كذلك.
     *
     * فالصيغة الواحدة لكليهما: `::timestamp` ثم `at time zone 'UTC'` (تُصرِّح
     * أن الساذج بتوقيت UTC فيصير لحظةً مطلقة) ثم `at time zone <tz>` (يعرضها
     * بتوقيت الرياض). والناتج `timestamp` في الطرفين، فيلتقيان بلا تحويل ضمني.
     *
     * ### ما كان يقع قبل ذلك
     *
     * كان الطرفان خاطئين **خطأً متقابلاً** يُخفي نفسه: على خادمٍ منطقته
     * الرياض ينزاح الطرفان معاً فيلتقيان، ويبدو التقرير سليماً وهو يضع بيعةَ
     * ما بعد منتصف الليل في اليوم السابق. وعلى خادمٍ منطقته UTC ينزاح طرفٌ
     * دون الآخر. أي أن **النتيجة كانت تتبع `TimeZone` جلسة القاعدة** — تختلف
     * بين جهاز المطوّر والخادم، وتتبدّل بتغيير إعداد لا علاقة له بالكود.
     *
     * وإصلاح طرفٍ واحدٍ يكسر التقابل فتسقط الصفوف من `left join` ويضيع
     * الإيراد كلّه — وهو ما التقطه `payment-flow.e2e.spec.ts` فعلاً أثناء
     * العمل. فالطرفان يُصلحان معاً أو لا يُمسّان.
     *
     * الحدود مُختبَرة في `revenue-series-timezone.e2e.spec.ts`.
     */
    const truncUnit = Prisma.raw(`'${whitelistUnit(unit)}'`);
    const tz = Prisma.raw(`'${REPORT_TZ}'`);

    return this.prisma.$queryRaw<Bucket[]>`
      with series as (
        select generate_series(
          date_trunc(
            ${truncUnit},
            ${from}::timestamp at time zone 'UTC' at time zone ${tz}
          ),
          date_trunc(
            ${truncUnit},
            ${to}::timestamp at time zone 'UTC' at time zone ${tz}
          ),
          ('1 ' || ${truncUnit})::interval
        ) as bucket
      ),
      sales as (
        select
          date_trunc(
            ${truncUnit},
            "paidAt" at time zone 'UTC' at time zone ${tz}
          ) as bucket,
          coalesce(sum(amount), 0)::float8 as revenue,
          count(*)::int as orders
        from payments
        where status = 'PAID' and "paidAt" >= ${from} and "paidAt" < ${to}
        group by 1
      )
      select
        series.bucket,
        coalesce(sales.revenue, 0)::float8 as revenue,
        coalesce(sales.orders, 0)::int as orders
      from series
      left join sales on sales.bucket = series.bucket
      order by series.bucket
    `;
  }

  /** أفضل الدورات مبيعاً في الفترة — بالإيراد لا بعدد العمليات. */
  async topCourses(query: TopCoursesQuery) {
    const { from, to } = resolveRange(query);

    const grouped = await this.prisma.payment.groupBy({
      by: ["courseId"],
      where: {
        status: "PAID",
        type: "ONE_TIME",
        courseId: { not: null },
        paidAt: { gte: from, lt: to },
      },
      _sum: { amount: true },
      _count: { _all: true },
      orderBy: { _sum: { amount: "desc" } },
      take: query.limit,
    });

    const courseIds = grouped
      .map((row) => row.courseId)
      .filter((id): id is string => id !== null);
    const courses = await this.prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, title: true, slug: true, price: true },
    });
    const byId = new Map(courses.map((c) => [c.id, c]));

    return grouped.map((row) => ({
      courseId: row.courseId,
      title: byId.get(row.courseId!)?.title ?? "معسكر محذوف",
      slug: byId.get(row.courseId!)?.slug ?? null,
      revenue: Number(row._sum.amount ?? 0),
      sales: row._count._all,
    }));
  }

  /** صحّة الاشتراكات: التوزيع الحالي + الإيراد الشهري المتكرر (MRR). */
  async subscriptions(query: ReportRangeQuery) {
    const { from, to } = resolveRange(query);

    const [byStatus, byPlan, newInRange, cancelledInRange, renewals] =
      await Promise.all([
        this.prisma.subscription.groupBy({
          by: ["status"],
          _count: { _all: true },
        }),
        this.prisma.subscription.groupBy({
          by: ["plan"],
          where: { status: "ACTIVE" },
          _count: { _all: true },
          _sum: { amount: true },
        }),
        this.prisma.subscription.count({
          where: { createdAt: { gte: from, lt: to } },
        }),
        this.prisma.subscription.count({
          where: { cancelledAt: { gte: from, lt: to } },
        }),
        this.prisma.payment.aggregate({
          where: {
            status: "PAID",
            type: "SUBSCRIPTION",
            paidAt: { gte: from, lt: to },
            metadata: { path: ["renewal"], equals: true },
          },
          _sum: { amount: true },
          _count: true,
        }),
      ]);

    // الخطة السنوية تُقسَّم على 12 لتوحيد وحدة القياس الشهرية
    const mrr = byPlan.reduce((total, row) => {
      const amount = Number(row._sum.amount ?? 0);
      return total + (row.plan === "YEARLY" ? amount / 12 : amount);
    }, 0);

    const active =
      byStatus.find((row) => row.status === "ACTIVE")?._count._all ?? 0;

    return {
      range: { from, to },
      byStatus: Object.fromEntries(
        byStatus.map((row) => [row.status, row._count._all]),
      ),
      byPlan: byPlan.map((row) => ({
        plan: row.plan,
        count: row._count._all,
        revenue: Number(row._sum.amount ?? 0),
      })),
      activeCount: active,
      mrr: round2(mrr),
      newInRange,
      cancelledInRange,
      /** نسبة الإلغاء إلى قاعدة المشتركين النشطين في نهاية الفترة */
      churnRatePct:
        active + cancelledInRange > 0
          ? round2((cancelledInRange / (active + cancelledInRange)) * 100)
          : 0,
      renewalRevenue: Number(renewals._sum.amount ?? 0),
      renewalCount: renewals._count,
    };
  }

  /** أداء الكوبونات: كم خصمت وكم إيراداً جلبت. */
  async coupons(query: ReportRangeQuery) {
    const { from, to } = resolveRange(query);

    const grouped = await this.prisma.payment.groupBy({
      by: ["couponId"],
      where: {
        status: "PAID",
        couponId: { not: null },
        paidAt: { gte: from, lt: to },
      },
      _sum: { amount: true, discountAmount: true },
      _count: { _all: true },
      orderBy: { _sum: { discountAmount: "desc" } },
      take: 50,
    });

    const couponIds = grouped
      .map((row) => row.couponId)
      .filter((id): id is string => id !== null);
    const coupons = await this.prisma.coupon.findMany({
      where: { id: { in: couponIds } },
      select: {
        id: true,
        code: true,
        type: true,
        value: true,
        isActive: true,
        maxRedemptions: true,
        redemptionCount: true,
      },
    });
    const byId = new Map(coupons.map((c) => [c.id, c]));

    const rows = grouped.map((row) => {
      const coupon = byId.get(row.couponId!);
      return {
        couponId: row.couponId,
        code: coupon?.code ?? "كوبون محذوف",
        type: coupon?.type ?? null,
        value: coupon ? Number(coupon.value) : null,
        isActive: coupon?.isActive ?? false,
        redemptionCount: coupon?.redemptionCount ?? 0,
        maxRedemptions: coupon?.maxRedemptions ?? null,
        usesInRange: row._count._all,
        revenue: Number(row._sum.amount ?? 0),
        discountGiven: Number(row._sum.discountAmount ?? 0),
      };
    });

    return {
      range: { from, to },
      items: rows,
      totalDiscountGiven: round2(
        rows.reduce((sum, row) => sum + row.discountGiven, 0),
      ),
      totalRevenueWithCoupon: round2(
        rows.reduce((sum, row) => sum + row.revenue, 0),
      ),
    };
  }

  /**
   * إيراد كل مرشد من دوراته، وحصّته حسب النسبة المضبوطة في الإعدادات.
   * النسبة قابلة للتغيير من اللوحة، فالصفحة لا تعرض رقماً مكتوباً في الكود.
   *
   * ## التجميع في القاعدة لا في الذاكرة
   *
   * كانت الدالة تجلب **كل** دفعات المدى صفّاً صفّاً (`findMany` بلا سقف) ثم
   * تجمعها في `Map`. مدىً سنوي على منصّة نشطة = آلاف الصفوف تعبر الشبكة
   * لتُنتج عشرة صفوف.
   *
   * والآن **تجميعة واحدة** على `(المرشد، الدورة)`: مسحٌ واحد للجدول يعطي
   * الأربعة معاً — الإيراد والحصة والمبيعات بجمع مجاميع المجموعات، وعدد
   * الدورات المتمايزة بعدّ المجموعات نفسها. وهذا بديل `count(distinct)` الذي
   * لا تعبّر عنه واجهة Prisma، وهو مضبوط لأن `where` يستبعد `courseId: null`.
   *
   * التجميع على المرشد وحده كان استعلاماً ثانياً بمسح ثانٍ لا يضيف معلومة:
   * كل ما فيه مشتقٌّ من هذا. وعدد الصفوف العائدة هنا محدود بـ(مرشدون ×
   * دوراتهم) لا بعدد الدفعات — وهو الفرق الذي يهمّ.
   *
   * صفّ `earningMentorId = null` يتجمّع وحده، وهو بالضبط دلو «المنصة» الذي
   * كان يبنيه `?? "platform"`.
   */
  async mentorRevenue(query: ReportRangeQuery) {
    const { from, to } = resolveRange(query);
    const where = {
      status: "PAID",
      type: "ONE_TIME",
      courseId: { not: null },
      paidAt: { gte: from, lt: to },
    } satisfies Prisma.PaymentWhereInput;

    const [currentSharePct, coursePairs] = await Promise.all([
      this.settings.get("finance.mentorSharePct"),
      this.prisma.payment.groupBy({
        by: ["earningMentorId", "courseId"],
        where,
        _sum: { amount: true, mentorShareAmount: true },
        _count: { _all: true },
      }),
    ]);

    // دورات بلا منشئ (استُوردت أو حُذف حسابه) تُجمع تحت «المنصة» بدل إسقاطها
    const totals = new Map<
      string,
      {
        mentorId: string | null;
        revenue: number;
        mentorShare: number;
        sales: number;
        courses: number;
      }
    >();
    for (const pair of coursePairs) {
      const key = pair.earningMentorId ?? "platform";
      const entry = totals.get(key) ?? {
        mentorId: pair.earningMentorId,
        revenue: 0,
        mentorShare: 0,
        sales: 0,
        courses: 0,
      };
      entry.revenue += Number(pair._sum.amount ?? 0);
      entry.mentorShare += Number(pair._sum.mentorShareAmount ?? 0);
      entry.sales += pair._count._all;
      // صفٌّ واحد لكل (مرشد، دورة) ⇒ عدّ الصفوف هو عدّ الدورات المتمايزة.
      entry.courses += 1;
      totals.set(key, entry);
    }

    const mentorIds = [...totals.values()]
      .map((entry) => entry.mentorId)
      .filter((id): id is string => id !== null);
    const mentors = await this.prisma.user.findMany({
      where: { id: { in: mentorIds }, deletedAt: null },
      select: { id: true, fullName: true, email: true },
    });
    const byMentor = new Map(mentors.map((mentor) => [mentor.id, mentor]));

    const items = [...totals.entries()]
      .map(([key, entry]) => {
        const mentor = entry.mentorId
          ? byMentor.get(entry.mentorId)
          : undefined;
        return {
          mentorId: entry.mentorId,
          name:
            mentor?.fullName ?? (key === "platform" ? "المنصة" : "مرشد محذوف"),
          email: mentor?.email ?? null,
          courses: entry.courses,
          sales: entry.sales,
          revenue: round2(entry.revenue),
          mentorShare: round2(entry.mentorShare),
          // الفرق يُحسب قبل التقريب لا بين رقمين مقرَّبين — كما كان.
          platformShare: round2(entry.revenue - entry.mentorShare),
        };
      })
      /*
       * فاصل التعادل بالاسم ثم بالمعرّف: الترتيب السابق عند تساوي الإيراد كان
       * ترتيب أوّل ظهور في `findMany` **بلا `orderBy`** — أي ترتيب صفوف
       * تُقرّره القاعدة ولا تضمنه، فيتبدّل بين نداءين على البيانات نفسها.
       * التثبيت هنا يجعل الصفحة مستقرّة، ولا يمسّ أي حالة كانت مضمونة قبله.
       */
      .sort(
        (a, b) =>
          b.revenue - a.revenue ||
          a.name.localeCompare(b.name, "ar") ||
          (a.mentorId ?? "").localeCompare(b.mentorId ?? ""),
      );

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

  /**
   * أرباح مرشد واحد: إجماليه، وشهره، ومنحنى ستة أشهر، وسجلّ مبيعاته.
   *
   * ## ثلاثة نطاقات مختلفة عمداً
   *
   * `totalAmount` كل التاريخ، و`series`/`monthAmount` آخر ستة أشهر، و`rows`
   * وحدها مُرقَّمة. فتقليب الصفحات **لا يحرّك** أياً من الأرقام العلوية — لو
   * حُسبت من الصفحة المعروضة لانكمش «إجمالي الأرباح» كلّما تصفّح المرشد.
   *
   * وكانت الدالة تجلب **كل** دفعات المرشد منذ أول بيعة ثم تحسب الثلاثة منها
   * في الذاكرة، وتُعيدها كلها في الرد. الآن: تجميعتان في القاعدة وصفحة واحدة.
   *
   * ## `monthAmount` من نفس مجموعة `series`
   *
   * الشهر الجاري دلوٌ في المنحنى نفسه لا استعلامٌ ثانٍ — فيستحيل أن تختلف
   * البطاقة عن العمود الذي يقابلها في الرسم، وهو ما كان مضموناً قبل الترقيم
   * لأنهما كانا يقرآن `rows` نفسها.
   */
  async mentorEarnings(mentorId: string, query: MentorEarningsQuery) {
    const now = new Date();
    const firstSeriesMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1),
    );

    /*
     * `courseId: { not: null }` يحلّ محلّ مرشِّح `payment.course !== null`
     * الذي كان يُطبَّق في الذاكرة بعد الجلب. وهو مكافئ تماماً لا تقريباً:
     * `course` مفتاح أجنبي بـ`Restrict`، فوجود `courseId` يعني وجود الصفّ.
     * وبغيره كانت الصفحة تعود ناقصة بعد الترشيح فتُخالف `total`.
     */
    const where = {
      status: "PAID",
      type: "ONE_TIME",
      paidAt: { not: null },
      earningMentorId: mentorId,
      courseId: { not: null },
    } satisfies Prisma.PaymentWhereInput;

    /*
     * نافذة المنحنى بهامش يومين قبل أول شهر: بداية الشهر بتوقيت الرياض تسبق
     * بدايته بتوقيت UTC بثلاث ساعات، والهامش يجنّبنا حساب اللحظة بالضبط.
     * ما زاد عن الأشهر الستة يسقط وحده — لا نقرأ إلا المفاتيح الستة أدناه.
     */
    const seriesWindowStart = new Date(
      firstSeriesMonth.getTime() - 2 * 86_400_000,
    );

    const [currentSharePct, totals, buckets, rows, total] = await Promise.all([
      this.settings.get("finance.mentorSharePct"),
      this.prisma.payment.aggregate({
        where,
        _sum: { mentorShareAmount: true },
      }),
      /*
       * تجميع الحصص بشهر **الرياض**.
       *
       * ⚠️ **تحويلان لا واحد** — و`paidAt` هو السبب: عموده في القاعدة
       * `timestamp WITHOUT time zone` (هكذا يُسقِط Prisma نوع `DateTime` على
       * PostgreSQL)، لا `timestamptz`. والقيمة المخزَّنة فيه لحظةُ UTC ساذجة.
       *
       * فـ`"paidAt" at time zone 'Asia/Riyadh'` وحده **يعمل بالاتجاه المعاكس**:
       * يُفسّر الساذج على أنه توقيت الرياض ويُخرج `timestamptz` — فلا يحوّل
       * شيئاً، ويبقى الشهر شهرَ UTC. الصحيح:
       *
       *   1. `at time zone 'UTC'`   → ساذجٌ يُفسَّر UTC فيصير لحظةً مطلقة
       *   2. `at time zone 'Asia/Riyadh'` → اللحظة تُعرض بتوقيت الرياض
       *
       * قِيس على القاعدة: `2026-03-31 22:00` يعطي `2026-03` بتحويلٍ واحد
       * (خطأ) و`2026-04` بتحويلين (صواب) — والفرق يظهر بين ٢١:٠٠ و٢٤:٠٠ UTC
       * وحدها، أي في ثلاث ساعات من كل يوم. اختباره في
       * `mentor-earnings-parity.e2e.spec.ts`.
       *
       * والمفتاح يعود **نصّاً** بصيغة `YYYY-MM` لا تاريخاً: `timestamp` بلا
       * منطقة يُعيد تفسيره سائق pg بمنطقة الخادم فيزيحه من جديد. والمجموع
       * `::float8` لأن `numeric` يصل نصّاً — وكلاهما فخّ نوعٍ يقع بصمت.
       *
       * كل القيم مُمرَّرة معاملاتٍ مربوطة (بما فيها المنطقة الزمنية): لا لصق
       * نصوص، ولا `$queryRawUnsafe`.
       */
      this.prisma.$queryRaw<Array<{ key: string; value: number }>>`
        select
          to_char(
            date_trunc(
              'month',
              "paidAt" at time zone 'UTC' at time zone ${REPORT_TZ}
            ),
            'YYYY-MM'
          ) as key,
          coalesce(sum("mentorShareAmount"), 0)::float8 as value
        from payments
        where status = 'PAID'
          and type = 'ONE_TIME'
          and "earningMentorId" = ${mentorId}::uuid
          and "courseId" is not null
          and "paidAt" >= ${seriesWindowStart}
        group by 1
      `,
      this.prisma.payment.findMany({
        where,
        /*
         * `paidAt` تنازلياً كما كان، و`id` فاصل تعادل: دفعتان في اللحظة
         * نفسها (تسوية دفعتين من webhook واحد) كانتا تترتّبان كما تشاء
         * القاعدة فيقفز صفّ بين الصفحتين.
         */
        orderBy: [{ paidAt: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          amount: true,
          mentorShareAmount: true,
          paidAt: true,
          user: { select: { fullName: true } },
          course: { select: { title: true } },
        },
      }),
      this.prisma.payment.count({ where }),
    ]);

    const rowsView = rows.map((payment) => ({
      id: payment.id,
      studentName: payment.user.fullName,
      courseTitle: payment.course?.title ?? "",
      grossAmount: Number(payment.amount),
      shareAmount: Number(payment.mentorShareAmount ?? 0),
      // `paidAt` غير فارغ بحكم `where` — والتأكيد للمترجم لا للمنطق.
      paidAt: payment.paidAt!.toISOString(),
    }));

    const byMonth = new Map(buckets.map((row) => [row.key, row.value]));
    const series = Array.from({ length: 6 }, (_, index) => {
      const month = new Date(
        Date.UTC(
          firstSeriesMonth.getUTCFullYear(),
          firstSeriesMonth.getUTCMonth() + index,
          1,
        ),
      );
      return {
        // تسمية المحور كما كانت حرفاً — اسم الشهر القصير بتوقيت الرياض.
        month: new Intl.DateTimeFormat("ar-SA", {
          month: "short",
          timeZone: REPORT_TZ,
        }).format(month),
        key: reportMonthKey(month),
        value: round2(byMonth.get(reportMonthKey(month)) ?? 0),
      };
    });

    const currentMonth = reportMonthKey(now);
    return {
      // من دلاء المنحنى نفسها — لا من استعلام ثانٍ قد يخالفه.
      monthAmount: round2(byMonth.get(currentMonth) ?? 0),
      totalAmount: round2(Number(totals._sum.mentorShareAmount ?? 0)),
      sharePct: currentSharePct,
      series: series.map(({ key: _key, ...entry }) => entry),
      // يبقى الاسم `rows` لا `items`: العقد القائم لا يُكسر بلا داعٍ.
      rows: rowsView,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.ceil(total / query.pageSize),
    };
  }

  /**
   * مستحقات المرشدين لشهر واحد، وإجمالي كل مرشد منذ أول بيعة، في مسح واحد.
   *
   * الشهر بتوقيت الرياض (UTC+3 ثابت بلا توقيت صيفي)، فحدّاه يُحسبان في JS
   * بدقّة ويُمرَّران معاملين مربوطين. `paidAt` عمود `timestamp` ساذج يحمل لحظة
   * UTC، لذا يُقارَن بلحظات UTC مباشرة — كما في `mentorEarnings`.
   *
   * ما يُحسب: دفعات `PAID` لمرة واحدة بدورة فقط. الدفعة المستردّة تخرج من
   * الشهر الذي دُفعت فيه لأن حالتها تتغيّر؛ فإن كان المرشد قد استلم حصته
   * فاستردادٌ لاحق يُسوّى يدوياً — والواجهة تقول ذلك صراحةً.
   */
  async mentorPayouts(query: MentorPayoutsQuery) {
    const month = query.month ?? reportMonthKey(new Date());
    const { start, end } = riyadhMonthBounds(month);

    const [currentSharePct, rows, first] = await Promise.all([
      this.settings.get("finance.mentorSharePct"),
      this.prisma.$queryRaw<
        Array<{
          mentorId: string | null;
          monthSales: number;
          monthRevenue: number;
          monthShare: number;
          totalSales: number;
          totalRevenue: number;
          totalShare: number;
        }>
      >`
        select
          "earningMentorId" as "mentorId",
          (count(*) filter (where "paidAt" >= ${start} and "paidAt" < ${end}))::int as "monthSales",
          coalesce(sum(amount) filter (where "paidAt" >= ${start} and "paidAt" < ${end}), 0)::float8 as "monthRevenue",
          coalesce(sum("mentorShareAmount") filter (where "paidAt" >= ${start} and "paidAt" < ${end}), 0)::float8 as "monthShare",
          count(*)::int as "totalSales",
          coalesce(sum(amount), 0)::float8 as "totalRevenue",
          coalesce(sum("mentorShareAmount"), 0)::float8 as "totalShare"
        from payments
        where status = 'PAID'
          and type = 'ONE_TIME'
          and "courseId" is not null
          and "paidAt" is not null
        group by 1
      `,
      this.prisma.payment.aggregate({
        where: {
          status: "PAID",
          type: "ONE_TIME",
          courseId: { not: null },
          paidAt: { not: null },
        },
        _min: { paidAt: true },
      }),
    ]);

    const mentorIds = rows
      .map((row) => row.mentorId)
      .filter((id): id is string => id !== null);
    const mentors = await this.prisma.user.findMany({
      where: { id: { in: mentorIds }, deletedAt: null },
      select: { id: true, fullName: true, email: true },
    });
    const byMentor = new Map(mentors.map((mentor) => [mentor.id, mentor]));

    const items = rows
      .map((row) => {
        const mentor = row.mentorId ? byMentor.get(row.mentorId) : undefined;
        return {
          mentorId: row.mentorId,
          name: mentor?.fullName ?? (row.mentorId ? "مرشد محذوف" : "المنصة"),
          email: mentor?.email ?? null,
          monthSales: row.monthSales,
          monthRevenue: round2(row.monthRevenue),
          monthShare: round2(row.monthShare),
          // الفرق قبل التقريب، كما في `mentorRevenue`.
          monthPlatformShare: round2(row.monthRevenue - row.monthShare),
          totalSales: row.totalSales,
          totalRevenue: round2(row.totalRevenue),
          totalShare: round2(row.totalShare),
        };
      })
      .sort(
        (a, b) =>
          b.monthShare - a.monthShare ||
          b.totalShare - a.totalShare ||
          a.name.localeCompare(b.name, "ar") ||
          (a.mentorId ?? "").localeCompare(b.mentorId ?? ""),
      );

    const sum = (pick: (row: (typeof items)[number]) => number) =>
      round2(items.reduce((total, row) => total + pick(row), 0));

    return {
      month,
      range: { from: start, to: end },
      mentorSharePct: currentSharePct,
      // أول شهر فيه بيعة، ليبني العميل قائمة الأشهر دون تخمين.
      firstMonth: first._min.paidAt ? reportMonthKey(first._min.paidAt) : null,
      items,
      totals: {
        monthSales: items.reduce((total, row) => total + row.monthSales, 0),
        monthRevenue: sum((row) => row.monthRevenue),
        monthShare: sum((row) => row.monthShare),
        monthPlatformShare: sum((row) => row.monthPlatformShare),
        totalSales: items.reduce((total, row) => total + row.totalSales, 0),
        totalRevenue: sum((row) => row.totalRevenue),
        totalShare: sum((row) => row.totalShare),
      },
    };
  }

  /** حصة مرشد في كل شهر (بتوقيت الرياض) منذ أول بيعة، الأحدث أولاً. */
  async mentorMonthlyHistory(mentorId: string) {
    const [mentor, buckets] = await Promise.all([
      this.prisma.user.findFirst({
        where: { id: mentorId, deletedAt: null },
        select: { id: true, fullName: true, email: true },
      }),
      this.prisma.$queryRaw<
        Array<{ key: string; sales: number; revenue: number; share: number }>
      >`
        select
          to_char(
            date_trunc('month', "paidAt" at time zone 'UTC' at time zone ${REPORT_TZ}),
            'YYYY-MM'
          ) as key,
          count(*)::int as sales,
          coalesce(sum(amount), 0)::float8 as revenue,
          coalesce(sum("mentorShareAmount"), 0)::float8 as share
        from payments
        where status = 'PAID'
          and type = 'ONE_TIME'
          and "courseId" is not null
          and "paidAt" is not null
          and "earningMentorId" = ${mentorId}::uuid
        group by 1
        order by 1 desc
      `,
    ]);

    const months = buckets.map((row) => ({
      month: row.key,
      sales: row.sales,
      revenue: round2(row.revenue),
      share: round2(row.share),
    }));
    return {
      mentor: mentor ?? null,
      months,
      totals: {
        sales: months.reduce((total, row) => total + row.sales, 0),
        revenue: round2(months.reduce((total, row) => total + row.revenue, 0)),
        share: round2(months.reduce((total, row) => total + row.share, 0)),
      },
    };
  }

  /**
   * مبيعات مرشد واحد لشهر (بتوقيت الرياض) أو لكل التاريخ: ملخّص، وتوزيع على
   * المعسكرات، وصفحة من العمليات بأسماء المشترين وتواريخها.
   *
   * الأرقام العلوية من `PAID` وحدها كبقية التقرير. والسجلّ يُظهر المستردّ
   * أيضاً بحالته — المحاسب الذي حوّل حصةً ثم استُردّت دفعتها يحتاج أن يراها
   * ليسوّيها، وإخفاؤها كان سيجعل الفرق بلا تفسير.
   */
  async mentorSales(mentorId: string, query: MentorSalesQuery) {
    const bounds = query.month ? riyadhMonthBounds(query.month) : null;
    const paidAt = bounds
      ? { gte: bounds.start, lt: bounds.end }
      : { not: null };
    const base = {
      type: "ONE_TIME",
      earningMentorId: mentorId,
      courseId: { not: null },
      paidAt,
    } satisfies Prisma.PaymentWhereInput;
    const paid = { ...base, status: "PAID" } satisfies Prisma.PaymentWhereInput;
    const listed = {
      ...base,
      status: { in: ["PAID", "REFUNDED"] },
    } satisfies Prisma.PaymentWhereInput;

    const [mentor, summary, refunded, byCourse, rows, total] =
      await Promise.all([
        this.prisma.user.findFirst({
          where: { id: mentorId },
          select: { id: true, fullName: true, email: true, deletedAt: true },
        }),
        this.prisma.payment.aggregate({
          where: paid,
          _sum: {
            amount: true,
            mentorShareAmount: true,
            discountAmount: true,
            studentDiscountAmount: true,
          },
          _count: { _all: true },
        }),
        this.prisma.payment.aggregate({
          where: { ...base, status: "REFUNDED" },
          _sum: { amount: true, mentorShareAmount: true },
          _count: { _all: true },
        }),
        this.prisma.payment.groupBy({
          by: ["courseId"],
          where: paid,
          _sum: { amount: true, mentorShareAmount: true },
          _count: { _all: true },
        }),
        this.prisma.payment.findMany({
          where: listed,
          // الأحدث أولاً، و`id` فاصل تعادل كي لا يقفز صفّ بين صفحتين.
          orderBy: [{ paidAt: "desc" }, { id: "desc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: {
            id: true,
            status: true,
            provider: true,
            amount: true,
            originalAmount: true,
            discountAmount: true,
            studentDiscountAmount: true,
            mentorSharePctSnapshot: true,
            mentorShareAmount: true,
            paidAt: true,
            refundedAt: true,
            user: { select: { id: true, fullName: true, email: true } },
            course: { select: { id: true, title: true } },
            coupon: { select: { code: true } },
          },
        }),
        this.prisma.payment.count({ where: listed }),
      ]);

    const courseIds = byCourse
      .map((row) => row.courseId)
      .filter((id): id is string => id !== null);
    const courses = await this.prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, title: true },
    });
    const titles = new Map(courses.map((course) => [course.id, course.title]));

    const num = (value: Prisma.Decimal | number | null | undefined) =>
      round2(Number(value ?? 0));

    return {
      mentor: mentor
        ? {
            id: mentor.id,
            fullName: mentor.fullName,
            email: mentor.email,
            deleted: mentor.deletedAt !== null,
          }
        : null,
      month: query.month ?? null,
      summary: {
        sales: summary._count._all,
        revenue: num(summary._sum.amount),
        share: num(summary._sum.mentorShareAmount),
        platformShare: round2(
          Number(summary._sum.amount ?? 0) -
            Number(summary._sum.mentorShareAmount ?? 0),
        ),
        discounts: round2(
          Number(summary._sum.discountAmount ?? 0) +
            Number(summary._sum.studentDiscountAmount ?? 0),
        ),
        refundedCount: refunded._count._all,
        refundedAmount: num(refunded._sum.amount),
        refundedShare: num(refunded._sum.mentorShareAmount),
      },
      courses: byCourse
        .map((row) => ({
          courseId: row.courseId,
          title: titles.get(row.courseId ?? "") ?? "معسكر محذوف",
          sales: row._count._all,
          revenue: num(row._sum.amount),
          share: num(row._sum.mentorShareAmount),
        }))
        .sort((a, b) => b.revenue - a.revenue || a.title.localeCompare(b.title, "ar")),
      rows: rows.map((row) => ({
        id: row.id,
        status: row.status,
        provider: row.provider,
        studentId: row.user.id,
        studentName: row.user.fullName,
        studentEmail: row.user.email,
        courseTitle: row.course?.title ?? "",
        amount: num(row.amount),
        listPrice: row.originalAmount === null ? null : num(row.originalAmount),
        discount: round2(
          Number(row.discountAmount ?? 0) +
            Number(row.studentDiscountAmount ?? 0),
        ),
        couponCode: row.coupon?.code ?? null,
        sharePct:
          row.mentorSharePctSnapshot === null
            ? null
            : Number(row.mentorSharePctSnapshot),
        share: num(row.mentorShareAmount),
        // `paidAt` غير فارغ بحكم `where`.
        paidAt: row.paidAt!.toISOString(),
        refundedAt: row.refundedAt?.toISOString() ?? null,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.ceil(total / query.pageSize),
    };
  }

  private async sumPaid(from: Date, to: Date) {
    const result = await this.prisma.payment.aggregate({
      where: { status: "PAID", paidAt: { gte: from, lt: to } },
      _sum: { amount: true, discountAmount: true },
      _count: true,
    });
    return {
      revenue: Number(result._sum.amount ?? 0),
      discount: Number(result._sum.discountAmount ?? 0),
      orders: result._count,
    };
  }
}

function reportMonthKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    timeZone: REPORT_TZ,
  }).formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

/** حدّا الشهر بتوقيت الرياض (UTC+3 ثابت) كلحظتي UTC: [بداية، بداية التالي). */
function riyadhMonthBounds(month: string): { start: Date; end: Date } {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  const offset = 3 * 3_600_000;
  return {
    start: new Date(Date.UTC(year, mon - 1, 1) - offset),
    end: new Date(Date.UTC(year, mon, 1) - offset),
  };
}

function resolveRange(query: ReportRangeQuery): { from: Date; to: Date } {
  const to = query.to ?? new Date();
  const from =
    query.from ?? new Date(to.getTime() - DEFAULT_RANGE_DAYS * 86_400_000);
  return { from, to };
}

/** الوحدة تُلصق في SQL نصاً — القائمة البيضاء هي ما يمنع الحقن. */
function whitelistUnit(unit: string): "day" | "week" | "month" {
  if (unit === "week" || unit === "month") return unit;
  return "day";
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function pctChange(before: number, after: number): number | null {
  if (before === 0) return after === 0 ? 0 : null; // نمو من صفر لا نسبة له
  return round2(((after - before) / before) * 100);
}
