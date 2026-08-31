import type { BadgeConditionType } from '@prisma/client';
import type { PrismaService } from '../../database/prisma/prisma.service';
import type { MetricValue } from './badge-operators';

/**
 * سجلّ المقاييس: كيف يُحسب كل `BadgeConditionType`.
 *
 * ### لماذا سجلّ لا سلسلة `if`
 *
 * هذا هو ما يجعل المحرّك مدفوعاً بالإعداد: إضافة وسام جديد تعني صفّاً في
 * `badge_rules` لا سطراً هنا. ولا يُضاف إلى هذا الملف إلا حين يحتاج وسامٌ
 * **مقياساً لم يوجد من قبل** — وهو حدث نادر بطبيعته.
 *
 * ### ولماذا كل مُحلِّل استعلام واحد
 *
 * المحرّك يحسب المقاييس **المتمايزة** مرّة واحدة لكل حدث بـ`Promise.all`.
 * فمئة وسام تشترط «عدد الدورات المكتملة» تُنتج استعلاماً واحداً. وأي مُحلِّل
 * يُضاف هنا بحلقة استعلامات يُفسد هذه الخاصية للجميع، لأن التقييم يجري
 * **داخل** إكمال الدورة وتسوية الدفعة حين لا يوجد Redis.
 */

/** بيانات الحدث الجاري — منها تُقرأ مقاييس `EVENT_*` بلا أي استعلام. */
export type BadgeEventData = Record<string, unknown> | null | undefined;

type Resolver = (
  prisma: PrismaService,
  userId: string,
  eventData: BadgeEventData,
) => Promise<MetricValue | undefined>;

const RESOLVERS: Record<BadgeConditionType, Resolver> = {
  /// شرط يمرّ دائماً — لوسام يُمنح بمجرّد وقوع الحدث (إنشاء الحساب مثلاً).
  ALWAYS: async () => 1,

  COMPLETED_COURSES_COUNT: (prisma, userId) =>
    prisma.enrollment.count({
      where: {
        studentId: userId,
        status: 'COMPLETED',
        course: { kind: 'COURSE', deletedAt: null },
      },
    }),

  // المعسكر ليس كياناً مستقلاً بل دورة بـ`kind = BOOTCAMP`، فالتمييز بالحقل.
  COMPLETED_BOOTCAMPS_COUNT: (prisma, userId) =>
    prisma.enrollment.count({
      where: {
        studentId: userId,
        status: 'COMPLETED',
        course: { kind: 'BOOTCAMP', deletedAt: null },
      },
    }),

  // الشهادة تخصّ `studentId` لا `userId`، والمسحوبة (`REVOKED`) لا تُحتسب.
  CERTIFICATES_COUNT: (prisma, userId) =>
    prisma.certificate.count({
      where: { studentId: userId, status: 'ISSUED' },
    }),

  // «مشروع مُنجز» = تسليم واجب **مُصحَّح**. `GRADED` لا `SUBMITTED`: التسليم
  // وحده ليس إنجازاً، وإلا نال الوسام من رفع ملفاً فارغاً.
  APPROVED_SUBMISSIONS_COUNT: (prisma, userId) =>
    prisma.assignmentSubmission.count({
      where: { studentId: userId, status: 'GRADED' },
    }),

  PAID_PAYMENTS_COUNT: (prisma, userId) =>
    prisma.payment.count({ where: { userId, status: 'PAID' } }),

  TOTAL_SPEND_SAR: async (prisma, userId) => {
    const sum = await prisma.payment.aggregate({
      _sum: { amount: true },
      where: { userId, status: 'PAID' },
    });
    return Number(sum._sum.amount ?? 0);
  },

  /**
   * ترتيب تسجيل المستخدم بين كل المستخدمين — لأوسمة «أول ٥٠ مشتركاً».
   *
   * يُحسب بعدّ من سبقه لا بعمود ترتيب مخزَّن: العمود المخزَّن يحتاج تحديثاً
   * عند كل حذف ويصير كاذباً إن نُسي. والعدّ هنا يجري مرّة عند إنشاء الحساب
   * لا في كل طلب.
   */
  REGISTRATION_ORDER: async (prisma, userId) => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { createdAt: true },
    });
    if (!user) return undefined;
    const earlier = await prisma.user.count({
      where: { createdAt: { lt: user.createdAt } },
    });
    return earlier + 1;
  },

  /// من بيانات الحدث مباشرةً — بلا استعلام إطلاقاً.
  EVENT_COURSE_KIND: async (_prisma, _userId, eventData) => {
    const kind = eventData?.['courseKind'];
    return typeof kind === 'string' ? kind : undefined;
  },
};

/**
 * يحسب المقاييس المطلوبة **مرّة واحدة لكل نوع**، متوازيةً.
 *
 * المُحلِّل الذي يرمي لا يُسقط التقييم كلّه: تُترك قيمته غائبة، و
 * `isEligible` تُسقط الوسام المعتمد عليها وحده. فعطبٌ في عدّ الشهادات لا
 * يمنع منح وسام يعتمد على عدد الدورات.
 */
export async function resolveMetrics(
  prisma: PrismaService,
  userId: string,
  types: BadgeConditionType[],
  eventData: BadgeEventData,
): Promise<Partial<Record<BadgeConditionType, MetricValue>>> {
  const entries = await Promise.all(
    types.map(async (type) => {
      try {
        return [type, await RESOLVERS[type](prisma, userId, eventData)] as const;
      } catch {
        return [type, undefined] as const;
      }
    }),
  );

  const metrics: Partial<Record<BadgeConditionType, MetricValue>> = {};
  for (const [type, value] of entries) {
    if (value !== undefined) metrics[type] = value;
  }
  return metrics;
}

/** أنواع المقاييس المعروفة — تستعملها الواجهة لبناء نموذج القاعدة. */
export const KNOWN_CONDITION_TYPES = Object.keys(RESOLVERS) as BadgeConditionType[];
