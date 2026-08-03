/**
 * مراقبة أخطاء الواجهة.
 *
 * بلا `NEXT_PUBLIC_SENTRY_DSN` لا يُحمَّل شيء ولا يُرسل شيء — الواجهة تعمل
 * كما هي تماماً. المفتاح يُقرأ **وقت البناء** لأن الواجهة تُصدَّر ثابتة
 * (`output: 'export'`)، فاضبطه في بيئة البناء لا في وقت التشغيل.
 */
import * as Sentry from '@sentry/react';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

export const errorMonitoringEnabled = Boolean(dsn);

let started = false;

export function initErrorMonitoring(): void {
  if (!dsn || started || typeof window === 'undefined') return;
  started = true;

  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? 'production',
    release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: Number(
      process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? '0.1',
    ),
    // لا نرسل الكوكيز ولا عناوين IP ولا محتوى الحقول.
    sendDefaultPii: false,
    // ضجيج المتصفحات والإضافات: يستهلك الحصّة ولا يدلّ على عطل في المنصّة.
    ignoreErrors: [
      'ResizeObserver loop limit exceeded',
      'ResizeObserver loop completed with undelivered notifications',
      'Non-Error promise rejection captured',
      /^Network ?Error$/i,
      /Failed to fetch/i,
      /Load failed/i,
    ],
    denyUrls: [/extensions\//i, /^chrome:\/\//i, /^moz-extension:\/\//i],
  });
}

/** يربط الأخطاء اللاحقة بالمستخدم الحالي (المعرّف فقط — بلا بريد ولا اسم). */
export function identifyForMonitoring(user: { id: string; role?: string } | null): void {
  if (!errorMonitoringEnabled) return;
  if (!user) {
    Sentry.setUser(null);
    return;
  }
  Sentry.setUser({ id: user.id });
  if (user.role) Sentry.setTag('role', user.role);
}
