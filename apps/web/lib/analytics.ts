/**
 * قياس التحويل: زيارة ← تسجيل ← بدء دفع ← شراء.
 *
 * بلا `NEXT_PUBLIC_POSTHOG_KEY` لا تُحمَّل المكتبة ولا يُرسل شيء — الواجهة
 * تعمل كما هي. المفتاح يُقرأ **وقت البناء** (التصدير ثابت)، فاضبطه في بيئة
 * البناء على CranL لا في وقت التشغيل.
 */
import posthog from 'posthog-js';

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
    mask_all_text: false,
    autocapture: { dom_event_allowlist: ['click'] },
  });
}

export function trackPageview(path: string): void {
  if (!analyticsEnabled) return;
  posthog.capture('$pageview', { $current_url: window.location.origin + path });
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

/** أحداث القمع. أسماؤها ثابتة: تغييرها يكسر التقارير المبنية عليها. */
export const AnalyticsEvent = {
  SIGNUP: 'signup_completed',
  CHECKOUT_STARTED: 'checkout_started',
  PURCHASE: 'purchase_completed',
  ENROLL_FREE: 'free_enrollment',
} as const;

type EventName = (typeof AnalyticsEvent)[keyof typeof AnalyticsEvent];

export function track(event: EventName, properties?: Record<string, unknown>): void {
  if (!analyticsEnabled) return;
  posthog.capture(event, properties);
}
