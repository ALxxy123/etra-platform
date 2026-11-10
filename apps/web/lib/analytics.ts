/**
 * قياس التحويل: زيارة ← تسجيل ← بدء دفع ← شراء.
 *
 * بلا `NEXT_PUBLIC_POSTHOG_KEY` لا يُرسل شيء — الواجهة تعمل كما هي.
 * المفتاح يُقرأ **وقت البناء** (التصدير ثابت)، فاضبطه في بيئة
 * البناء على CranL لا في وقت التشغيل.
 */
import { sanitizeAnalyticsEvent, sanitizeAnalyticsProperties, sanitizeAnalyticsUrl } from './analyticsPrivacy';

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();

export const analyticsEnabled = Boolean(key && host);

type PostHogClient = typeof import('posthog-js').default;

let ready: Promise<PostHogClient> | null = null;

/** التحليلات لا يجوز أن تُسقط الواجهة: فشل جلب الحزمة يُبتلع. */
function withClient(use: (posthog: PostHogClient) => void): void {
  ready?.then(use).catch(() => undefined);
}

export function initAnalytics(): void {
  if (!analyticsEnabled || ready || typeof window === 'undefined') return;

  ready = import('posthog-js').then(({ default: posthog }) => posthog);
  // الرفض يُعالَج عند كل استعمال (`withClient`)؛ هنا يمنع تحذير «unhandled».
  ready.catch(() => undefined);
}

export function trackPageview(path: string): void {
  if (!analyticsEnabled) return;
  // العنوان يُحسب الآن لا بعد وصول المكتبة: المسار قد يتغيّر قبلها.
  const url = sanitizeAnalyticsUrl(window.location.origin + path);
  withClient((posthog) => posthog.capture('$pageview', { $current_url: url }));
}

/**
 * يربط الأحداث السابقة (زائر مجهول) بالمستخدم بعد دخوله، فيكتمل القمع من
 * أول زيارة إلى الشراء بدل أن ينقطع عند التسجيل.
 */
export function identifyUser(user: { id: string; role?: string } | null): void {
  if (!analyticsEnabled) return;
  if (!user) {
    withClient((posthog) => posthog.reset());
    return;
  }
  // المعرّف فقط — لا بريد ولا اسم.
  withClient((posthog) =>
    posthog.identify(user.id, user.role ? { role: user.role } : undefined),
  );
}

/**
 * أحداث القمع. أسماؤها ثابتة: تغييرها يكسر التقارير المبنية عليها.
 *
 * **القسم الثاني ليس تكراراً لتقرير التعلّم في لوحة الأدمن.** ذاك يقرأ
 * القاعدة فيعرف ما *حدث* — درسٌ أُكمل، جلسةٌ حُضرت. وهذا يلتقط ما **لا** تراه
 * القاعدة: تصفّحٌ لم يُنتج تسجيلاً، ودرسٌ فُتح ولم يُكمل، وتسجيلٌ بُدئ ثم
 * تُرك. تسرّبٌ لا يترك صفّاً في جدول لا يُقاس إلا هنا.
 */
export const AnalyticsEvent = {
  SIGNUP: 'signup_completed',
  CHECKOUT_STARTED: 'checkout_started',
  PURCHASE: 'purchase_completed',
  ENROLL_FREE: 'free_enrollment',

  /** رحلة ما بعد الشراء — ما لا يظهر في جداول التقدّم. */
  COURSE_VIEWED: 'course_viewed',
  LESSON_STARTED: 'lesson_started',
  LESSON_COMPLETED: 'lesson_completed',
  SESSION_JOINED: 'live_session_joined',
  ASSIGNMENT_SUBMITTED: 'assignment_submitted',
  AMBASSADOR_APPLICATION_SUBMITTED: 'ambassador_application_submitted',
  MENTOR_APPLICATION_SUBMITTED: 'mentor_application_submitted',
} as const;

type EventName = (typeof AnalyticsEvent)[keyof typeof AnalyticsEvent];

export function track(event: EventName, properties?: Record<string, unknown>): void {
  if (!analyticsEnabled) return;
  // التنقية الآن لا لاحقاً: الكائن قد يتغيّر قبل وصول المكتبة.
  const safe = properties ? sanitizeAnalyticsProperties(properties) : undefined;
  withClient((posthog) => posthog.capture(event, safe));
}
