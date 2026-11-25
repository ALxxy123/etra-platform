/**
 * @etra/constants — مصدر الحقيقة الوحيد للقيم الثابتة المشتركة
 * بين الواجهة (web) والخادم (api). تطابق enums في Prisma schema.
 */

// نصوص الهوية: الاسم والواصف والعنوان ووصف الميتا والركائز وبيانات التواصل.
// لاحقة `.js` مطلوبة — الحزمة على `moduleResolution: NodeNext`.
export * from './brand.js';

export const ROLES = {
  ADMIN: 'ADMIN',
  MENTOR: 'MENTOR',
  STUDENT: 'STUDENT',
  AMBASSADOR: 'AMBASSADOR',
  /** قسم المالية: يراقب المال ويسجّله، ولا يدير منصة ولا محتوى ولا مستخدمين. */
  FINANCE: 'FINANCE',
} as const;
export type Role = (typeof ROLES)[keyof typeof ROLES];

export const PERMISSIONS = {
  PLATFORM_MANAGE: 'platform:manage',
  USERS_MANAGE: 'users:manage',
  COURSES_MANAGE: 'courses:manage',
  CONTENT_MANAGE: 'content:manage',
  PAYMENTS_MANAGE: 'payments:manage',
  BLOG_MANAGE: 'blog:manage',
  STUDENTS_MENTOR: 'students:mentor',
  ASSIGNMENTS_REVIEW: 'assignments:review',
  COURSES_LEARN: 'courses:learn',
  ASSIGNMENTS_SUBMIT: 'assignments:submit',
  PAYMENTS_CREATE: 'payments:create',
  CERTIFICATES_READ: 'certificates:read',
  AMBASSADOR_READ: 'ambassador:read',
  AMBASSADOR_EARNINGS: 'ambassador:earnings',
  PROFILE_MANAGE: 'profile:manage',
  NOTIFICATIONS_READ: 'notifications:read',

  /**
   * صلاحيات المال، مفصولة عن `PAYMENTS_MANAGE` العام عمداً: «يرى المدفوعات»
   * و«يسترد بتجاوز الضوابط» قراران مختلفان في الخطورة، ودمجهما في صلاحية
   * واحدة يعني أن مانح الأولى يمنح الثانية بلا قصد.
   */
  FINANCE_READ: 'finance:read',
  FINANCE_RECORD: 'finance:record',
  FINANCE_REFUND: 'finance:refund',
  FINANCE_REFUND_OVERRIDE: 'finance:refund-override',
  /**
   * تعديل الإعدادات المالية (مجموعة `finance` في كتالوج الإعدادات: حدّ تابي،
   * نسبة المرشد، خصم الطالب، صلاحية روابط الدفع). يُفحص في الخدمة نفسها ويُدقَّق
   * كل تعديل. الأدمن يملكه ضمناً، ودور المالية لا يملكه.
   */
  FINANCE_SETTINGS_MANAGE: 'finance:settings.manage',
  ACCESS_GRANT: 'access:grant',
  WALLET_READ: 'wallet.read',
  WALLET_DETAILS: 'wallet.details',
  WALLET_REPORTS: 'wallet.reports',
  WALLET_CREDIT: 'wallet.credit',
  WALLET_DEBIT: 'wallet.debit',
  WALLET_ADJUSTMENT_APPROVE: 'wallet.adjustment.approve',
  WALLET_CASHBACK_MANAGE: 'wallet.cashback.manage',
  WALLET_REFUND_POLICY_MANAGE: 'wallet.refund-policy.manage',
  WALLET_POLICY_MANAGE: 'wallet.policy.manage',
  WALLET_EXPORT: 'wallet.export',
  WALLET_AUDIT_READ: 'wallet.audit.read',
  /** Request a two-person review (hold release, late-payment refund). */
  WALLET_REVIEW_REQUEST: 'wallet.review.request',
  /** Decide such a review; never on one's own request. */
  WALLET_REVIEW_APPROVE: 'wallet.review.approve',

  /**
   * «إرشاد إترا» — منتج مستقل عن المعسكرات، فصلاحياته مستقلة: إدارة محتوى
   * المسارات والباقات، ودور المرشد فيه، وتعلّم الطالب. مفصولة عن
   * `COURSES_MANAGE` كي لا يدير مرشدُ معسكرٍ كتالوجَ الإرشاد بلا قصد.
   */
  GUIDANCE_MANAGE: 'guidance:manage',
  GUIDANCE_MENTOR: 'guidance:mentor',
  GUIDANCE_LEARN: 'guidance:learn',
} as const;
export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  [ROLES.ADMIN]: Object.values(PERMISSIONS),
  [ROLES.MENTOR]: [
    PERMISSIONS.PROFILE_MANAGE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.COURSES_MANAGE,
    PERMISSIONS.CONTENT_MANAGE,
    PERMISSIONS.STUDENTS_MENTOR,
    PERMISSIONS.ASSIGNMENTS_REVIEW,
    PERMISSIONS.GUIDANCE_MENTOR,
  ],
  [ROLES.STUDENT]: [
    PERMISSIONS.PROFILE_MANAGE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.COURSES_LEARN,
    PERMISSIONS.ASSIGNMENTS_SUBMIT,
    PERMISSIONS.PAYMENTS_CREATE,
    PERMISSIONS.CERTIFICATES_READ,
    PERMISSIONS.GUIDANCE_LEARN,
  ],
  [ROLES.AMBASSADOR]: [
    PERMISSIONS.PROFILE_MANAGE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.AMBASSADOR_READ,
    PERMISSIONS.AMBASSADOR_EARNINGS,
    PERMISSIONS.PAYMENTS_CREATE,
  ],
  /**
   * المالية ترى المال وتسجّله وتسترد داخل النافذة. ولا تملك
   * `FINANCE_REFUND_OVERRIDE` ولا `ACCESS_GRANT`: الأول يسحب مالاً خارج
   * الضوابط، والثاني يفتح وصولاً بلا مقابل — وكلاهما قرار إداري لا محاسبي.
   */
  [ROLES.FINANCE]: [
    PERMISSIONS.PROFILE_MANAGE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.FINANCE_RECORD,
    PERMISSIONS.FINANCE_REFUND,
  ],
};

export const USER_STATUS = {
  PENDING: 'PENDING',
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type UserStatus = (typeof USER_STATUS)[keyof typeof USER_STATUS];

export const COURSE_STATUS = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type CourseStatus = (typeof COURSE_STATUS)[keyof typeof COURSE_STATUS];

export const COURSE_LEVEL = {
  BEGINNER: 'BEGINNER',
  INTERMEDIATE: 'INTERMEDIATE',
  ADVANCED: 'ADVANCED',
} as const;
export type CourseLevel = (typeof COURSE_LEVEL)[keyof typeof COURSE_LEVEL];

export const ENROLLMENT_STATUS = {
  ACTIVE: 'ACTIVE',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
} as const;
export type EnrollmentStatus =
  (typeof ENROLLMENT_STATUS)[keyof typeof ENROLLMENT_STATUS];

export const PAYMENT_TYPE = {
  ONE_TIME: 'ONE_TIME',
  SUBSCRIPTION: 'SUBSCRIPTION',
} as const;
export type PaymentType = (typeof PAYMENT_TYPE)[keyof typeof PAYMENT_TYPE];

export const PAYMENT_STATUS = {
  PENDING: 'PENDING',
  PAID: 'PAID',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
} as const;
export type PaymentStatus = (typeof PAYMENT_STATUS)[keyof typeof PAYMENT_STATUS];

/**
 * مهلة تقديم طلب الاسترداد بالأيام من تاريخ السداد.
 *
 * مصدر واحد للنصّ القانوني (`refundScreens`/`legalScreens`) وللفحص الخادمي
 * (`refund-window.ts`) معاً: رقمٌ في وثيقة ورقمٌ في شرط `if` يتباعدان بصمت،
 * فتَعِد السياسة بمدة ويرفض الخادم بأخرى — وحارس مصدر يثبّت التوافق.
 */
export const REFUND_WINDOW_DAYS = 3;

export const PAYMENT_PROVIDER = {
  MOYASAR: 'MOYASAR',
  MOCK: 'MOCK',
} as const;
export type PaymentProvider =
  (typeof PAYMENT_PROVIDER)[keyof typeof PAYMENT_PROVIDER];

export const COUPON_TYPE = {
  PERCENTAGE: 'PERCENTAGE',
  FIXED: 'FIXED',
} as const;
export type CouponType = (typeof COUPON_TYPE)[keyof typeof COUPON_TYPE];

export const COUPON_SCOPE = {
  ALL: 'ALL',
  COURSES: 'COURSES',
  SUBSCRIPTIONS: 'SUBSCRIPTIONS',
  SPECIFIC_COURSES: 'SPECIFIC_COURSES',
} as const;
export type CouponScope = (typeof COUPON_SCOPE)[keyof typeof COUPON_SCOPE];

export const SUPPORT_CATEGORY = {
  TECHNICAL: 'TECHNICAL',
  BILLING: 'BILLING',
  CONTENT: 'CONTENT',
  OTHER: 'OTHER',
} as const;
export type SupportCategory =
  (typeof SUPPORT_CATEGORY)[keyof typeof SUPPORT_CATEGORY];

export const SUPPORT_PRIORITY = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
} as const;
export type SupportPriority =
  (typeof SUPPORT_PRIORITY)[keyof typeof SUPPORT_PRIORITY];

export const SUPPORT_STATUS = {
  OPEN: 'OPEN',
  PENDING: 'PENDING',
  RESOLVED: 'RESOLVED',
  CLOSED: 'CLOSED',
} as const;
export type SupportStatus =
  (typeof SUPPORT_STATUS)[keyof typeof SUPPORT_STATUS];

/**
 * حالات الاقتراح — أربع لأن الأدمن يحتاج التمييز بين «لم أقرأه بعد» و«قرأته
 * ولم أقرّر» و«سننفّذه» و«لن ننفّذه». وليست حالات تذكرة دعم: الاقتراح لا
 * يُفتح ويُغلق، بل يُدرس ويُقبل أو يُردّ.
 */
export const SUGGESTION_STATUS = {
  NEW: 'NEW',
  REVIEWING: 'REVIEWING',
  ACCEPTED: 'ACCEPTED',
  DECLINED: 'DECLINED',
} as const;
export type SuggestionStatus =
  (typeof SUGGESTION_STATUS)[keyof typeof SUGGESTION_STATUS];

export const ANNOUNCEMENT_AUDIENCE = {
  ALL: 'ALL',
  STUDENTS: 'STUDENTS',
  MENTORS: 'MENTORS',
  AMBASSADORS: 'AMBASSADORS',
} as const;
export type AnnouncementAudience =
  (typeof ANNOUNCEMENT_AUDIENCE)[keyof typeof ANNOUNCEMENT_AUDIENCE];

export const SUBSCRIPTION_PLAN = {
  MONTHLY: 'MONTHLY',
  YEARLY: 'YEARLY',
} as const;
export type SubscriptionPlan =
  (typeof SUBSCRIPTION_PLAN)[keyof typeof SUBSCRIPTION_PLAN];

export const SUBSCRIPTION_STATUS = {
  PENDING: 'PENDING',
  ACTIVE: 'ACTIVE',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
} as const;
export type SubscriptionStatus =
  (typeof SUBSCRIPTION_STATUS)[keyof typeof SUBSCRIPTION_STATUS];

export const COMMISSION_STATUS = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  PAID: 'PAID',
  CANCELLED: 'CANCELLED',
} as const;
export type CommissionStatus =
  (typeof COMMISSION_STATUS)[keyof typeof COMMISSION_STATUS];

export const CERTIFICATE_STATUS = {
  ISSUED: 'ISSUED',
  REVOKED: 'REVOKED',
} as const;
export type CertificateStatus =
  (typeof CERTIFICATE_STATUS)[keyof typeof CERTIFICATE_STATUS];

/** قيمة العمولة الافتراضية للسفير (ريال سعودي) لكل اشتراك */
export const DEFAULT_AMBASSADOR_COMMISSION_SAR = 15;

/** العملة الافتراضية */
export const DEFAULT_CURRENCY = 'SAR';

/** مدد التوكنات */
export const AUTH = {
  ACCESS_TOKEN_TTL: '15m',
  REFRESH_TOKEN_TTL: '7d',
  REFRESH_COOKIE_NAME: 'etra_rt',
} as const;

/** أحداث Socket.io في الوقت الحقيقي */
export const SOCKET_EVENTS = {
  NOTIFICATION_NEW: 'notification:new',
  ASSIGNMENT_SUBMITTED: 'assignment:submitted',
  ASSIGNMENT_REVIEWED: 'assignment:reviewed',
  ENROLLMENT_CONFIRMED: 'enrollment:confirmed',
  CERTIFICATE_READY: 'certificate:ready',
  COURSE_PROGRESS_UPDATED: 'course:progress-updated',
  CHAT_MESSAGE_NEW: 'chat:message',
  CHAT_CONVERSATION_NEW: 'chat:conversation',
  /** رسالة جديدة في محادثات السفراء (المجموعة أو الخاص) — الحمولة مخصّصة لكل مستلم. */
  AMBASSADOR_CHAT_MESSAGE: 'ambassador-chat:message',
  /** تغيّرت رسالة قائمة: أُخفيت، أُعيدت، ثُبّتت أو حُذفت. */
  AMBASSADOR_CHAT_UPDATED: 'ambassador-chat:updated',
  /** تغيّرت حالة (تقييد، قراءة الصندوق، معالجة) — العميل يعيد جلب الملخّص. */
  AMBASSADOR_CHAT_STATE: 'ambassador-chat:state',
} as const;

/** أسماء طوابير BullMQ */
export const QUEUES = {
  EMAIL: 'email-queue',
  CERTIFICATE: 'certificate-queue',
  PAYMENT: 'payment-queue',
  BADGE: 'badge-queue',
} as const;
