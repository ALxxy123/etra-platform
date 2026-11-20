/**
 * نموذج شاشة المعاملات — أشكال ما يردّه الخادم وتحويلاته النقيّة.
 *
 * كل حقل هنا يردّه `listPageForAdmin` أو `adminPaymentDetail` فعلاً. لا يُضاف
 * حقل لا يعرفه الباكند: عمودٌ يُملأ بالتخمين تقريرٌ كاذب.
 */

export type PaymentStatus = "PENDING" | "PAID" | "FAILED" | "REFUNDED";

export type AdminPaymentRow = {
  id: string;
  amount: number | string;
  currency: string;
  status: PaymentStatus | string;
  provider: string;
  type: string;
  createdAt: string;
  paidAt: string | null;
  refundedAt: string | null;
  originalAmount: number | string | null;
  discountAmount: number | string | null;
  studentDiscountAmount: number | string | null;
  moyasarPaymentId: string | null;
  offlineReference: string | null;
  accessGrantedAt: string | null;
  settlementPending: boolean;
  user: {
    id: string;
    fullName: string | null;
    email: string | null;
    phone: string | null;
  } | null;
  course: { id: string; title: string | null; slug: string | null } | null;
  bootcampSeatOrder?: { courseId: string; courseTitle: string; giftRecipientEmail: string | null; isGift?: boolean } | null;
  subscription: { plan: string | null; status: string | null } | null;
  coupon: { code: string } | null;
  invoice: { number: string } | null;
};

export type StatusStats = Record<PaymentStatus, number>;

export type AdminPaymentsPage = {
  items: AdminPaymentRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  stats: { counts: StatusStats; amounts: StatusStats };
};

const ZERO: StatusStats = { PENDING: 0, PAID: 0, FAILED: 0, REFUNDED: 0 };

export const EMPTY_ADMIN_PAYMENTS_PAGE: AdminPaymentsPage = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 50,
  totalPages: 0,
  stats: { counts: ZERO, amounts: ZERO },
};

/**
 * خادمٌ منشور قبل إضافة `stats` يردّ الصفحة بلاها؛ فالشاشة لا تنهار بين نشر
 * الواجهة ونشر الخادم، وتعرض أصفاراً بدل `undefined`.
 */
export function normalizePaymentsPage(raw: unknown): AdminPaymentsPage {
  const page = (raw ?? {}) as Partial<AdminPaymentsPage>;
  return {
    ...EMPTY_ADMIN_PAYMENTS_PAGE,
    ...page,
    items: Array.isArray(page.items) ? page.items : [],
    stats: {
      counts: { ...ZERO, ...(page.stats?.counts ?? {}) },
      amounts: { ...ZERO, ...(page.stats?.amounts ?? {}) },
    },
  };
}

export type AdminPaymentFilters = {
  status: PaymentStatus | "ALL";
  provider: string;
  giftOnly?: boolean;
  q: string;
  /** `YYYY-MM-DD` كما يعطيه حقل التاريخ */
  from: string;
  to: string;
};

export const EMPTY_FILTERS: AdminPaymentFilters = {
  status: "ALL",
  provider: "ALL",
  q: "",
  from: "",
  to: "",
};

/**
 * حدود اليوم **بتوقيت الرياض** لا بتوقيت متصفّح المشرف: «معاملات ٢٨ سبتمبر»
 * تعني يوم الرياض، ومشرفٌ مسافر كان سيرى يوماً مزاحاً بفارق منطقته.
 */
export function riyadhDayBoundary(date: string, edge: "start" | "end"): string {
  return edge === "start"
    ? `${date}T00:00:00.000+03:00`
    : `${date}T23:59:59.999+03:00`;
}

export function paymentsQuery(page: number, filters: AdminPaymentFilters): string {
  const params = new URLSearchParams({ page: String(page), pageSize: "50" });
  if (filters.status !== "ALL") params.set("status", filters.status);
  if (filters.provider !== "ALL") params.set("provider", filters.provider);
  if (filters.giftOnly) params.set("kind", "GIFT");
  const q = filters.q.trim();
  if (q) params.set("q", q);
  if (filters.from) params.set("from", riyadhDayBoundary(filters.from, "start"));
  if (filters.to) params.set("to", riyadhDayBoundary(filters.to, "end"));
  return `/payments/admin/page?${params.toString()}`;
}

export const PROVIDER_LABELS: Record<string, string> = {
  STREAMPAY: "بطاقة (StreamPay)",
  TABBY: "تابي (تقسيط)",
  OFFLINE: "تحويل بنكي",
  MOYASAR: "ميسّر",
  MOCK: "تجريبي",
  WALLET: "رصيد المحفظة",
};

export function providerLabel(provider: string): string {
  return PROVIDER_LABELS[provider] ?? provider;
}

/** ما دونه لا نسمّي الدفعة «لم تكتمل» — يطابق `CHECKOUT_IN_PROGRESS_MS` في الخادم. */
export const IN_PROGRESS_MS = 30 * 60 * 1000;

export type StatusView = {
  label: string;
  tone: "success" | "warning" | "error" | "gray" | "info";
};

/**
 * «معلّق» وحدها كانت تجمع عميلاً ما زال يدفع وعميلاً ترك الشراء منذ يوم.
 * العمر هو ما يفرّق بينهما، وهو مسجَّل.
 */
export function statusView(
  row: Pick<AdminPaymentRow, "status" | "createdAt">,
  now: number = Date.now(),
): StatusView {
  switch (row.status) {
    case "PAID":
      return { label: "مدفوعة", tone: "success" };
    case "FAILED":
      return { label: "فشلت", tone: "error" };
    case "REFUNDED":
      return { label: "مستردّة", tone: "gray" };
    case "PENDING": {
      const age = now - new Date(row.createdAt).getTime();
      return age < IN_PROGRESS_MS
        ? { label: "قيد الدفع", tone: "info" }
        : { label: "لم تكتمل", tone: "warning" };
    }
    default:
      return { label: row.status, tone: "gray" };
  }
}

export function productTitle(row: Pick<AdminPaymentRow, "course" | "bootcampSeatOrder" | "subscription" | "type">): string {
  if (row.bootcampSeatOrder) return row.bootcampSeatOrder.courseTitle;
  if (row.course?.title) return row.course.title;
  if (row.subscription?.plan === "YEARLY") return "اشتراك سنوي قديم";
  if (row.type === "SUBSCRIPTION") return "اشتراك شهري قديم";
  return `دفعة ${row.type ?? "غير مصنّفة"}`;
}

export function isGiftTransaction(row: Pick<AdminPaymentRow, "bootcampSeatOrder">): boolean {
  return row.bootcampSeatOrder?.isGift ?? Boolean(row.bootcampSeatOrder?.giftRecipientEmail);
}

export function toNumber(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/**
 * عدد محاولات العميل لنفس المنتج **في الصفحة المعروضة**. محاولتان متتاليتان
 * بفارق دقيقة (كما في شكوى 2026-09-28) علامةُ عميلٍ أراد الدفع وتعثّر — لا
 * عميلٍ تردّد. ولا تُعدّ خارج الصفحة: التفاصيل تعرض السجلّ الكامل.
 */
export function attemptCounts(rows: AdminPaymentRow[]): Map<string, number> {
  const key = (row: AdminPaymentRow) => {
    const order = row.bootcampSeatOrder;
    const product = order
      ? `seats:${order.courseId}:${isGiftTransaction(row) ? "gift" : "order"}:${order.giftRecipientEmail ?? ""}`
      : row.course?.id ?? row.type;
    return `${row.user?.id ?? "?"}:${product}`;
  };
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(key(row), (totals.get(key(row)) ?? 0) + 1);
  const byRow = new Map<string, number>();
  for (const row of rows) byRow.set(row.id, totals.get(key(row)) ?? 1);
  return byRow;
}

/** نسبة إتمام الدفع: ما دُفع (ولو استُرِدّ لاحقاً) من كل ما بدأ. */
export function completionRate(counts: StatusStats): number | null {
  const started = counts.PAID + counts.PENDING + counts.FAILED + counts.REFUNDED;
  if (!started) return null;
  return ((counts.PAID + counts.REFUNDED) / started) * 100;
}

export const CSV_HEADER = [
  "المعرّف",
  "التاريخ",
  "العميل",
  "البريد",
  "الجوال",
  "المنتج",
  "الوسيلة",
  "السعر الأصلي",
  "خصم الكوبون",
  "الكوبون",
  "خصم الطالب",
  "المبلغ",
  "الحالة",
  "تاريخ الدفع",
  "رقم الفاتورة",
  "مرجع البوابة",
  "نوع العملية",
  "بريد مستلم الإهداء",
];

export function csvRow(row: AdminPaymentRow): Array<string | number> {
  return [
    row.id,
    row.createdAt,
    row.user?.fullName ?? "",
    row.user?.email ?? "",
    row.user?.phone ?? "",
    productTitle(row),
    providerLabel(row.provider),
    toNumber(row.originalAmount ?? row.amount),
    toNumber(row.discountAmount),
    row.coupon?.code ?? "",
    toNumber(row.studentDiscountAmount),
    toNumber(row.amount),
    statusView(row).label,
    row.paidAt ?? "",
    row.invoice?.number ?? "",
    row.moyasarPaymentId ?? row.offlineReference ?? "",
    isGiftTransaction(row) ? "إهداء" : "",
    row.bootcampSeatOrder?.giftRecipientEmail ?? "",
  ];
}

// ───────────────────────────── التفاصيل ─────────────────────────────

export type PaymentAttempt = {
  id: string;
  status: string;
  provider: string;
  amount: number | string;
  createdAt: string;
  paidAt: string | null;
};

export type PaymentDiagnosis = {
  code: string;
  tone: "success" | "warning" | "error" | "info";
  title: string;
  detail: string;
};

export type AdminPaymentDetail = AdminPaymentRow & {
  receiptSentAt: string | null;
  accessRevokedAt: string | null;
  mentorShareAmount: number | string | null;
  mentorSharePctSnapshot?: number | string | null;
  /** طلب المحفظة إن موّلت المحفظةُ جزءاً من البيع؛ `amount` حينها هو الجزء النقدي وحده. */
  walletFunding?: {
    total: number | string;
    wallet: number | string;
    external: number | string;
    status: string;
  } | null;
  /**
   * حصة مرشد حُفظت على قيمة البيع في دفعة محفظة (قبل 1.85.0) فتخالف القاعدة
   * (النسبة × المدفوع نقداً). `blockedReason` يمنع التصحيح الآلي.
   */
  mentorShareCorrection?: {
    stored: number | string;
    expected: number | string;
    overpaid: number | string;
    blockedReason: string | null;
  } | null;
  offlineTransferredAt: string | null;
  user: (AdminPaymentRow["user"] & { createdAt?: string | null }) | null;
  coupon: { code: string; type: string; value: number | string } | null;
  invoice: { number: string; issuedAt: string; total: number | string } | null;
  refundAudits: Array<{
    id: string;
    reason: string;
    note: string | null;
    overridden: boolean;
    amount: number | string;
    createdAt: string;
    actor: { fullName: string | null } | null;
  }>;
  manualAudits: Array<{
    id: string;
    reference: string;
    amount: number | string;
    transferredAt: string;
    note: string | null;
    createdAt: string;
    actor: { fullName: string | null } | null;
  }>;
  attempts: PaymentAttempt[];
  diagnosis: PaymentDiagnosis;
};

export type AmountBreakdown = {
  listPrice: number;
  coupon: number;
  student: number;
  /** قيمة البيع بعد الخصومات: نقد البوابة + رصيد المحفظة. */
  saleTotal: number;
  /** ما خُصم من رصيد محفظة الطالب. */
  wallet: number;
  /** ما دفعه العميل نقداً عبر البوابة أو التحويل. */
  external: number;
  mentorShare: number | null;
  mentorSharePct: number | null;
  /** النقد المدفوع ناقص حصة المرشد — ما يبقى للمنصة فعلاً (رصيد المحفظة ليس دخلاً). */
  platformShare: number | null;
};

const toMinor = (value: number) => Math.round(value * 100);

/**
 * تفصيل مبلغ دفعة واحدة. `amount` في الدفعة هو النقد الخارجي وحده، وعليه
 * تُحسب حصة المرشد منذ 1.85.0 (قبلها كانت على قيمة البيع كاملة، فقد تظهر حصة
 * المنصة سالبة في دفعات محفظة قديمة — وهذا صحيح ويكشف ما دُفع زيادةً).
 * الحساب بالهللات كي لا يظهر ٦٫٩٣٩٩.
 */
export function amountBreakdown(payment: AdminPaymentDetail): AmountBreakdown {
  const cash = toNumber(payment.amount);
  const funding = payment.walletFunding ?? null;
  const saleTotal = funding ? toNumber(funding.total) : cash;
  const external = funding ? toNumber(funding.external) : cash;
  const mentorShare =
    payment.status === "PAID" &&
    payment.mentorShareAmount !== null &&
    payment.mentorShareAmount !== undefined
      ? toNumber(payment.mentorShareAmount)
      : null;
  const pct =
    payment.mentorSharePctSnapshot === null || payment.mentorSharePctSnapshot === undefined
      ? null
      : toNumber(payment.mentorSharePctSnapshot);
  return {
    listPrice: toNumber(payment.originalAmount ?? payment.amount),
    coupon: toNumber(payment.discountAmount),
    student: toNumber(payment.studentDiscountAmount),
    saleTotal,
    wallet: funding ? toNumber(funding.wallet) : 0,
    external,
    mentorShare,
    mentorSharePct: mentorShare === null ? null : pct,
    platformShare:
      mentorShare === null ? null : (toMinor(external) - toMinor(mentorShare)) / 100,
  };
}

/** لماذا لا يُصحَّح الفرق آلياً — بلغة المشرف لا رمز الخادم. */
export const SHARE_CORRECTION_BLOCKERS: Record<string, string> = {
  PAYMENT_NOT_PAID: "الدفعة ليست مدفوعة الآن.",
  NO_MENTOR: "الدفعة بلا مرشد مستحق.",
  SETTLEMENT_PENDING: "تسوية الدفعة ما زالت جارية — أعد المحاولة بعد اكتمالها.",
  WALLET_ORDER_NOT_FUNDED: "طلب المحفظة في مرحلة استرداد أو مراجعة.",
  REFUND_IN_PROGRESS: "على الدفعة استرداد (كلّي أو جزئي) — تُراجَع الحصة يدوياً.",
};

/** رابط واتساب من رقم محفوظ بأيّ صيغة سعودية (05…، 9665…، +9665…). */
export function whatsappLink(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  const local = digits.match(/^(?:966|0)?(5\d{8})$/);
  return local ? `https://wa.me/966${local[1]}` : null;
}

export const REFUND_REASON_LABELS: Record<string, string> = {
  REQUESTED_BY_CUSTOMER: "بطلب العميل",
  DUPLICATE: "دفعة مكرّرة",
  FRAUDULENT: "احتيال",
  OTHER: "أخرى",
};
