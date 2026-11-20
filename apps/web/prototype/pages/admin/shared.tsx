import "../admin-tables.css";

export type AdminPaymentSummary = {
  todayRevenue: number;
  monthRevenue: number;
  yearRevenue: number;
  totalRevenue: number;
  paidCount: number;
  todayPaidCount: number;
  monthPaidCount: number;
  yearPaidCount: number;
  /** كل الدفعات المعلّقة منذ بدء المنصة — لا مدى زمني. */
  pendingCount: number;
  /** معلّقة بدأت قبل أقل من ٣٠ دقيقة: العميل غالباً ما زال في صفحة الدفع. */
  pendingInProgressCount?: number;
  /** معلّقة أقدم من ذلك: «لم تكتمل» في صفحة المعاملات. */
  pendingAbandonedCount?: number;
  failedCount: number;
};

export type AdminUser = {
  id: string;
  fullName: string;
  avatarUrl?: string | null;
  email: string;
  role: string;
  status: string;
  phone?: string | null;
  bio?: string | null;
  lastLoginAt?: string | null;
  createdAt?: string | null;
  /** إعفاء هذا الحساب من رمز الدخول — طابع زمني أو عدم */
  loginOtpExemptAt?: string | null;
  /** التحقق بخطوتين بتطبيق مصادقة مفعّل — يُعاد لحسابات الطاقم فقط. */
  totpEnabled?: boolean;
};

export type AdminPaginated<T> = {
  items: T[];
  total: number;
};

export const EMPTY_PAYMENT_SUMMARY: AdminPaymentSummary = {
  todayRevenue: 0,
  monthRevenue: 0,
  yearRevenue: 0,
  totalRevenue: 0,
  paidCount: 0,
  todayPaidCount: 0,
  monthPaidCount: 0,
  yearPaidCount: 0,
  pendingCount: 0,
  failedCount: 0,
};

export function roleLabel(role: string) {
  if (role === "FINANCE") return "المالية";
  if (role === "ADMIN") return "إدارة";
  if (role === "MENTOR") return "مرشد";
  if (role === "AMBASSADOR") return "سفير";
  return "طالب";
}

export function statusLabel(status: string) {
  if (status === "PAID") return "مدفوع";
  if (status === "ACTIVE") return "نشط";
  if (status === "PENDING") return "معلق";
  if (status === "FAILED") return "فشل";
  if (status === "REFUNDED") return "مسترد";
  if (status === "SUSPENDED") return "موقوف";
  return status;
}

export function AdminEmpty({ text }: { text: string }) {
  return (
    <p className="etra-small" style={{ margin: 0, fontWeight: 700 }}>
      {text}
    </p>
  );
}

export type RevenuePoint = { bucket: string; revenue: number; orders: number };

export type TopCourseRow = {
  courseId: string | null;
  title: string;
  revenue: number;
  sales: number;
  giftSales?: number;
};

export function bucketLabel(iso: string, granularity: string): string {
  const date = new Date(iso);
  if (granularity === "month") {
    return date.toLocaleDateString("ar-SA", {
      month: "short",
      year: "numeric",
    });
  }
  return date.toLocaleDateString("ar-SA", { day: "numeric", month: "short" });
}
