/**
 * قياس التحويل: زيارة ← تسجيل ← بدء دفع ← شراء.
 *
 * بلا `NEXT_PUBLIC_POSTHOG_KEY` لا تُحمَّل المكتبة ولا يُرسل شيء — الواجهة
 * تعمل كما هي. المفتاح يُقرأ **وقت البناء** (التصدير ثابت)، فاضبطه في بيئة
 * البناء على CranL لا في وقت التشغيل.
 */
import posthog from 'posthog-js';
import { sanitizeAnalyticsEvent, sanitizeAnalyticsProperties, sanitizeAnalyticsUrl } from './analyticsPrivacy';

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() || 'https://eu.i.posthog.com';

export const analyticsEnabled = Boolean(key);

let started = false;

export function initAnalytics(): void {
  if (!key || started || typeof window === 'undefined') return;
  started = true;

  posthog.init(key, {
    api_host: host,
    // الموجّه في المتصفح لا يُعيد تحميل الصفحة، فالالتقاط التلقائي يسجّل
    // زيارة واحدة للجلسة كلها. نرسلها يدوياً عند كل تغيّر مسار.
    capture_pageview: false,
    capture_pageleave: true,
    persistence: 'localStorage+cookie',
    // لا نلتقط قيم الحقول: نماذجنا فيها بريد وكلمات مرور.
    mask_all_text: true,
    mask_all_element_attributes: true,
    disable_session_recording: true,
    before_send: sanitizeAnalyticsEvent,
    autocapture: { dom_event_allowlist: ['click'] },
  });
}

export function trackPageview(path: string): void {
  if (!analyticsEnabled) return;
  posthog.capture('$pageview', { $current_url: sanitizeAnalyticsUrl(window.location.origin + path) });
}

/**
 * يربط الأحداث السابقة (زائر مجهول) بالمستخدم بعد دخوله، فيكتمل القمع من
 * أول زيارة إلى الشراء بدل أن ينقطع عند التسجيل.
 */
export function identifyUser(user: { id: string; role?: string } | null): void {
  if (!analyticsEnabled) return;
  if (!user) {
    posthog.reset();
    return;
  }
  // المعرّف فقط — لا بريد ولا اسم.
  posthog.identify(user.id, user.role ? { role: user.role } : undefined);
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
} as const;

type EventName = (typeof AnalyticsEvent)[keyof typeof AnalyticsEvent];

export function track(event: EventName, properties?: Record<string, unknown>): void {
  if (!analyticsEnabled) return;
  posthog.capture(event, properties ? sanitizeAnalyticsProperties(properties) : undefined);
}
