import type { PaymentProvider, PaymentStatus, Prisma } from "@prisma/client";
import { GIFT_VIA_INVITE } from "./bootcamp-seat-gifts";

/**
 * ما تحتاجه شاشة المعاملات فوق صفّ الدفعة الخام: فلترة على السجلّ كلّه،
 * وتشخيصٌ مقروء لكل حالة.
 *
 * دوالّ نقيّة بلا Prisma حيّة — فتُختبر مباشرة، والخدمة تمرّر لها ما قرأته.
 */

export type AdminPaymentFilters = {
  status?: PaymentStatus;
  provider?: PaymentProvider;
  q?: string;
  from?: string;
  to?: string;
  courseId?: string;
  kind?: "GIFT";
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * البحث نصّ واحد يطابق ما يبحث به المشرف فعلاً: اسم العميل أو بريده أو
 * جواله، أو اسم المنتج، أو مرجعاً (رقم الفاتورة، مرجع التحويل، الكوبون،
 * معرّف البوابة). المعرّف الكامل يطابق مساواةً لأن العمود `uuid` لا نصّ.
 */
export function buildAdminPaymentWhere(
  filters: AdminPaymentFilters,
): Prisma.PaymentWhereInput {
  const where: Prisma.PaymentWhereInput = {};
  const and: Prisma.PaymentWhereInput[] = [];
  if (filters.status) where.status = filters.status;
  if (filters.provider) where.provider = filters.provider;
  if (filters.courseId) {
    const { courseId } = filters;
    and.push({ OR: [{ courseId }, { bootcampSeatOrder: { is: { courseId } } }] });
  }
  if (filters.kind === "GIFT") {
    and.push({ OR: [
      { bootcampSeatOrder: { is: { giftRecipientEmail: { not: null } } } },
      { ...GIFT_VIA_INVITE, bootcampSeatOrder: { isNot: null } },
    ] });
  }
  if (and.length) where.AND = and;

  if (filters.from || filters.to) {
    where.createdAt = {
      ...(filters.from ? { gte: new Date(filters.from) } : {}),
      ...(filters.to ? { lte: new Date(filters.to) } : {}),
    };
  }

  const q = filters.q?.trim();
  if (q) {
    const text = { contains: q, mode: "insensitive" as const };
    const or: Prisma.PaymentWhereInput[] = [
      { user: { fullName: text } },
      { user: { email: text } },
      { user: { phone: { contains: q } } },
      { course: { title: text } },
      { bootcampSeatOrder: { is: { courseTitle: text } } },
      { bootcampSeatOrder: { is: { giftRecipientEmail: text } } },
      {
        ...GIFT_VIA_INVITE,
        bootcampSeatOrder: { is: { invites: { some: { claimedAt: { not: null }, email: text } } } },
      },
      { moyasarPaymentId: q },
      { offlineReference: q },
      { invoice: { number: q } },
      { coupon: { code: { equals: q, mode: "insensitive" } } },
    ];
    if (UUID.test(q)) or.unshift({ id: q });
    where.OR = or;
  }
  return where;
}

/** ما دونه لا نسمّي الدفعة «لم تكتمل»: قد يكون العميل ما زال في نموذج الدفع. */
export const CHECKOUT_IN_PROGRESS_MS = 30 * 60 * 1000;

export type PaymentDiagnosisCode =
  | "PAID_DELIVERED"
  | "PAID_NO_ACCESS"
  | "SETTLEMENT_PENDING"
  | "REFUNDED"
  | "FAILED"
  | "IN_PROGRESS"
  | "SUPERSEDED"
  | "AWAITING_TABBY"
  | "ABANDONED";

export type PaymentDiagnosis = {
  code: PaymentDiagnosisCode;
  tone: "success" | "warning" | "error" | "info";
  title: string;
  detail: string;
};

type DiagnosablePayment = {
  id: string;
  status: PaymentStatus;
  provider: PaymentProvider;
  createdAt: Date;
  courseId: string | null;
  accessGrantedAt: Date | null;
  settlementPending: boolean;
  metadata: unknown;
};

type Attempt = { id: string; status: PaymentStatus; createdAt: Date };

/**
 * يشرح حالة الدفعة بلغة المشرف، **مما هو مسجَّل فقط**.
 *
 * «معلّق» وحدها كانت تجمع أربع حالات مختلفة جداً: عميل ما زال يدفع، وعميل
 * أتمّ الشراء في محاولة لاحقة، وعميل تركه، وتقسيط ينتظر قرار تابي. التمييز
 * بينها هو ما يقرّر إن كان على الإدارة أن تتواصل مع العميل أم لا.
 */
export function diagnosePayment(
  payment: DiagnosablePayment,
  attempts: Attempt[],
  now: Date = new Date(),
): PaymentDiagnosis {
  if (payment.status === "PAID") {
    if (payment.settlementPending) {
      return {
        code: "SETTLEMENT_PENDING",
        tone: "warning",
        title: "مدفوعة — والتسوية لم تكتمل",
        detail:
          "وصل المال، وإحدى خطوات ما بعد الدفع (الوصول أو الفاتورة أو الإيصال) لم تنجح بعد. تُعاد تلقائياً دون تدخّل.",
      };
    }
    if (payment.courseId && !payment.accessGrantedAt) {
      return {
        code: "PAID_NO_ACCESS",
        tone: "warning",
        title: "مدفوعة بلا وصول مسجَّل",
        detail:
          "الدفعة مدفوعة ولا يوجد طابع لمنح الوصول. تحقّق من تسجيل الطالب في المعسكر.",
      };
    }
    return {
      code: "PAID_DELIVERED",
      tone: "success",
      title: "مدفوعة وسُلِّم الوصول",
      detail: "اكتمل الدفع وكل خطوات التسوية.",
    };
  }

  if (payment.status === "REFUNDED") {
    return {
      code: "REFUNDED",
      tone: "info",
      title: "مستردّة",
      detail: "أُعيد المبلغ وسُحب الوصول.",
    };
  }

  if (payment.status === "FAILED") {
    return {
      code: "FAILED",
      tone: "error",
      title: "رفضت البوابة المحاولة",
      detail:
        "أبلغت البوابة بفشل الدفع (رفض البطاقة أو إلغاء العميل أو فشل التحقّق البنكي). لم يُحصَّل مال.",
    };
  }

  // PENDING
  const later = attempts.filter(
    (attempt) =>
      attempt.id !== payment.id &&
      attempt.createdAt.getTime() > payment.createdAt.getTime(),
  );
  if (later.some((attempt) => attempt.status === "PAID")) {
    return {
      code: "SUPERSEDED",
      tone: "info",
      title: "محاولة سابقة — أتمّ العميل الشراء لاحقاً",
      detail:
        "للعميل دفعة مدفوعة لاحقة للمنتج نفسه، فهذه المحاولة لا تحتاج متابعة.",
    };
  }

  if (now.getTime() - payment.createdAt.getTime() < CHECKOUT_IN_PROGRESS_MS) {
    return {
      code: "IN_PROGRESS",
      tone: "info",
      title: "قد يكون العميل في صفحة الدفع الآن",
      detail: "بدأت العملية منذ أقلّ من نصف ساعة.",
    };
  }

  if (payment.provider === "TABBY") {
    return {
      code: "AWAITING_TABBY",
      tone: "warning",
      title: "لم يُكمل العميل طلب التقسيط",
      detail:
        "لم تؤكّد تابي الطلب. المهمة المجدولة تراجع حالته لدى تابي تلقائياً.",
    };
  }

  const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
  const reminded = typeof metadata.abandonedReminderAt === "string";
  const retries = later.length;
  return {
    code: "ABANDONED",
    tone: "warning",
    title: "لم يُكمل العميل الدفع",
    detail: [
      "لم يصل من البوابة إشعار نجاح ولا فشل — في الغالب لم يُرسِل العميل الدفع من نموذج البوابة (أغلق النافذة، أو تعثّر Apple Pay أو التحقّق البنكي)، فلم يُحصَّل مال.",
      retries
        ? `حاول العميل ${retries === 1 ? "مرة أخرى" : `${retries} مرات أخرى`} بعدها ولم ينجح.`
        : "",
      reminded ? "أُرسل له تذكير بإكمال الشراء." : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}
