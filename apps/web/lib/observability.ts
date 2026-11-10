/**
 * مراقبة أخطاء الواجهة.
 *
 * بلا `NEXT_PUBLIC_SENTRY_DSN` لا يُحمَّل شيء ولا يُرسل شيء — الواجهة تعمل
 * كما هي تماماً. المفتاح يُقرأ **وقت البناء** لأن الواجهة تُصدَّر ثابتة
 * (`output: 'export'`)، فاضبطه في بيئة البناء لا في وقت التشغيل.
 *
 * ⚠️ لا استيراد ثابت لـ`@sentry/react` في أي ملف من الحزمة الأولى. المكتبة
 * (~٤٩KB مضغوطة) كانت تُحمَّل وتُحلَّل في كل زيارة والمراقبة معطّلة أصلاً
 * (لا DSN في بناء الإنتاج)، لأن حاجز الأخطاء كان يستورد منها `ErrorBoundary`.
 * الآن تُجلب بـ`import()` عند وجود DSN فقط، ويحرس ذلك `observability.spec.ts`.
 */
import type { ErrorInfo } from 'react';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

export const errorMonitoringEnabled = Boolean(dsn);

type SentryModule = typeof import('@sentry/react');

/*
 * وعدٌ واحد تمرّ به كل نداءات المراقبة: التهيئة أولاً ثم ما بعدها بالترتيب،
 * ورفضه (شبكة، حاجب إعلانات) يُبتلع — المراقبة لا تُسقط الواجهة أبداً.
 */
let ready: Promise<SentryModule> | null = null;

function withSentry(use: (sentry: SentryModule) => void): void {
  ready?.then(use).catch(() => undefined);
}

export function initErrorMonitoring(): void {
  if (!dsn || ready || typeof window === 'undefined') return;

  ready = import('@sentry/react').then((Sentry) => {
    Sentry.init({
      dsn,
      environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? 'production',
      // بلا ضبط صريح يُشتقّ من رقم الإصدار المحقون وقت البناء، فيُعرف أيّ
      // إصدار أدخل الخطأ دون متغيّر يُنسى تحديثه مع كل نشر.
      release:
        process.env.NEXT_PUBLIC_SENTRY_RELEASE?.trim() ||
        (process.env.NEXT_PUBLIC_APP_VERSION
          ? `etra-web@${process.env.NEXT_PUBLIC_APP_VERSION}`
          : undefined),
      integrations: [Sentry.browserTracingIntegration()],
      tracesSampleRate: Number(
        process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? '0.1',
      ),
      // لا نرسل الكوكيز ولا عناوين IP ولا محتوى الحقول.
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: {
          request: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user', 'authorization', 'cookie', 'x-api-key'] },
          response: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user', 'authorization', 'set-cookie', 'x-api-key'] },
        },
        httpBodies: [],
        urlQueryParams: {
          deny: ['forwarded', '-ip', 'remote-', 'via', '-user', 'token', 'jwt', 'api_key', 'apikey'],
        },
        genAI: { inputs: false, outputs: false },
        databaseQueryData: false,
        graphQL: { document: false, variables: false },
      },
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
    return Sentry;
  });
  ready.catch(() => undefined);
}

/** يربط الأخطاء اللاحقة بالمستخدم الحالي (المعرّف فقط — بلا بريد ولا اسم). */
export function identifyForMonitoring(user: { id: string; role?: string } | null): void {
  if (!errorMonitoringEnabled) return;
  if (!user) {
    withSentry((Sentry) => Sentry.setUser(null));
    return;
  }
  withSentry((Sentry) => {
    Sentry.setUser({ id: user.id });
    if (user.role) Sentry.setTag('role', user.role);
  });
}

/**
 * خطأ عرض التقطه `AppErrorBoundary`. كان `ErrorBoundary` من Sentry يرسله
 * بنفسه؛ هذه الدالة تحفظ السلوك نفسه (الخطأ + مكدّس المكوّنات) بلا استيراد
 * المكتبة ثابتاً.
 */
export function captureRenderError(error: unknown, info: ErrorInfo): void {
  if (!errorMonitoringEnabled) return;
  withSentry((Sentry) =>
    Sentry.captureException(error, {
      contexts: { react: { componentStack: info.componentStack ?? undefined } },
    }),
  );
}
