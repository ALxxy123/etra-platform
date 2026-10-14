export const TICKET_STATUS_LABELS: Record<string, string> = {
  OPEN: "مفتوحة",
  PENDING: "بانتظار العميل",
  RESOLVED: "محلولة",
  CLOSED: "مغلقة",
};
export const TICKET_PRIORITY_LABELS: Record<string, string> = {
  LOW: "منخفضة",
  MEDIUM: "متوسطة",
  HIGH: "عالية",
};
export const TICKET_CATEGORY_LABELS: Record<string, string> = {
  TECHNICAL: "تقني",
  BILLING: "فوترة",
  CONTENT: "محتوى",
  OTHER: "أخرى",
};
export const SERVICE_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "نشط",
  COMPLETED: "مكتمل",
  EXPIRED: "منتهي",
  REVOKED: "مسحوب",
  COURSE_REMOVED: "المعسكر محذوف",
  PENDING: "قيد الانتظار",
  PAID: "مدفوعة",
  FAILED: "فشلت",
  REFUNDED: "مستردة",
  CANCELLED: "ملغى",
  IN_PROGRESS: "قيد التنفيذ",
  NOT_STARTED: "لم يبدأ",
  SUBMITTED: "تم التسليم",
  REVIEWED: "تمت المراجعة",
  APPROVED: "مقبول",
  REJECTED: "مرفوض",
  ISSUED: "صادرة",
  PUBLISHED: "منشور",
  DRAFT: "مسودة",
  ARCHIVED: "مؤرشف",
  SUSPENDED: "موقوف",
  CREDIT: "إضافة",
  DEBIT: "خصم",
  MONTHLY: "شهري",
  YEARLY: "سنوي",
  GRADED: "تم التقييم",
  RETURNED: "أُعيد للتعديل",
  INACTIVE: "غير نشط",
};
export function supportDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-SA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Riyadh",
    calendar: "gregory",
  }).format(date);
}
export function profileLink(id: string, role: string): string | null {
  const path = {
    STUDENT: "students",
    MENTOR: "mentors",
    AMBASSADOR: "ambassadors",
  }[role as "STUDENT" | "MENTOR" | "AMBASSADOR"];
  return path ? `/admin/users/${path}/${encodeURIComponent(id)}` : null;
}
export function safeSupportFileUrl(value?: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
export type TicketUser = {
  id: string;
  fullName: string;
  email?: string;
} | null;
export type AdminTicket = {
  id: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  createdAt: string;
  lastReplyAt: string;
  user: TicketUser;
  assignedTo?: { id: string; fullName: string } | null;
  assignedToId?: string | null;
  _count?: { messages: number };
};
export type TicketDetail = AdminTicket & {
  closedAt?: string | null;
  messages: {
    id: string;
    body: string;
    isStaff: boolean;
    createdAt: string;
    author?: { fullName?: string | null } | null;
  }[];
};
export type RequesterProfile = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  bio: string | null;
  role: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  lastLoginAt: string | null;
  emailVerifiedAt: string | null;
  studentEmail: string | null;
  studentVerifiedAt: string | null;
  studentVerifiedUntil: string | null;
  studentVerificationMethod: string | null;
  studentUniversity: { id: string; name: string } | null;
  assignedMentors: { mentor: { id: string; fullName: string } }[];
  mentorProfile: {
    title: string | null;
    specialization: string | null;
    expertise: string[];
    hiredAt: string | null;
    deletedAt: string | null;
  } | null;
  ambassadorProfile: {
    code: string;
    isActive: boolean;
    totalEarnings: string | number;
    commissionPerSubscription: string | number;
    payoutAccountName: string | null;
    payoutBankName: string | null;
    payoutIban: string | null;
    deletedAt: string | null;
    _count: { referrals: number; sales: number; payouts: number };
  } | null;
  wallet: {
    balance: string | number;
    currency: string;
    _count: { transactions: number };
  } | null;
  _count: {
    enrollments: number;
    payments: number;
    invoices: number;
    subscriptions: number;
    submissions: number;
    quizAttempts: number;
    certificates: number;
    lessonProgress: number;
    supportTickets: number;
    mentoredEnrollments: number;
    createdCourses: number;
  };
};
export type RequesterSection =
  | "enrollments"
  | "payments"
  | "invoices"
  | "subscriptions"
  | "assignments"
  | "quizzes"
  | "certificates"
  | "lessons"
  | "tickets"
  | "courses"
  | "wallet";
type Course = {
  id: string;
  title: string;
  slug: string;
  kind?: string;
  deletedAt?: string | null;
};
export type RequesterRow = {
  id: string;
  status?: string;
  subject?: string;
  category?: string;
  priority?: string;
  type?: string;
  provider?: string;
  course?: Course | null;
  mentor?: { fullName: string } | null;
  hasAccess?: boolean;
  accessState?: string;
  progressPercent?: number;
  enrolledAt?: string;
  expiresAt?: string | null;
  accessStartsAt?: string | null;
  accessPolicyVersion?: string | null;
  activeGrantId?: string | null;
  amount?: string | number;
  currency?: string;
  originalAmount?: string | number | null;
  discountAmount?: string | number | null;
  studentDiscountAmount?: string | number | null;
  coupon?: { code: string } | null;
  invoice?: { number: string } | null;
  number?: string;
  subtotal?: string | number;
  total?: string | number;
  buyerName?: string | null;
  buyerEmail?: string | null;
  payment?: { status: string; course?: Course | null };
  paidAt?: string | null;
  refundedAt?: string | null;
  offlineReference?: string | null;
  plan?: string;
  autoRenew?: boolean;
  startedAt?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  cancelledAt?: string | null;
  assignment?: {
    title: string;
    maxScore: number;
    course: Course;
    dueAt?: string | null;
    kind?: string;
  };
  quiz?: { title: string; passingScore: number; course: Course };
  score?: number | null;
  attemptNo?: number;
  passed?: boolean;
  certificateNumber?: string;
  source?: string;
  revokedAt?: string | null;
  emailedAt?: string | null;
  content?: string | null;
  fileUrl?: string | null;
  feedback?: string | null;
  reviewedBy?: { fullName: string } | null;
  lesson?: { title: string; module: { course: Course } };
  watchedSeconds?: number;
  description?: string | null;
  submittedAt?: string | null;
  reviewedAt?: string | null;
  completedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  issuedAt?: string;
  lastReplyAt?: string;
  _count?: { messages?: number; enrollments?: number };
  title?: string;
  kind?: string;
};
