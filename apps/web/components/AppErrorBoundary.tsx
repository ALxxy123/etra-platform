'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { captureRenderError } from '../lib/observability';

/**
 * حاجز أخطاء العرض. بدونه أي استثناء داخل شجرة React يُفرغ الصفحة كلها
 * فيرى المستخدم بياضاً بلا تفسير ولا مخرج — وهو أسوأ من رسالة خطأ صريحة.
 *
 * حاجز React عادي لا يستورد Sentry: كان يستعمل `ErrorBoundary` منها فتدخل
 * المكتبة كلها في الحزمة الأولى والمراقبة معطّلة أصلاً. الإبلاغ يمرّ عبر
 * `captureRenderError` الذي لا يفعل شيئاً بلا DSN ويجلب المكتبة عند وجوده.
 */
export class AppErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    captureRenderError(error, info);
  }

  override render(): ReactNode {
    return this.state.failed ? <ErrorFallback /> : this.props.children;
  }
}

function ErrorFallback() {
  return (
    <div
      dir="rtl"
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: '2rem',
        background: 'var(--bg-page, #fff)',
        color: 'var(--text-primary, #111)',
        fontFamily: 'var(--font-ui, system-ui)',
      }}
    >
      <div style={{ maxWidth: '32rem', textAlign: 'center' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '.75rem' }}>
          حدث خطأ غير متوقّع
        </h1>
        <p
          style={{
            color: 'var(--text-secondary, #555)',
            lineHeight: 1.9,
            marginBottom: '1.5rem',
          }}
        >
          وصلنا تنبيه بالمشكلة وسنعالجها. جرّب تحديث الصفحة، وإن تكرّر الأمر
          تواصل معنا وسنساعدك.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            background: 'var(--color-primary, #5234b7)',
            color: 'var(--text-on-primary, #fff)',
            border: 0,
            borderRadius: '.75rem',
            padding: '.75rem 1.75rem',
            fontSize: '1rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          تحديث الصفحة
        </button>
      </div>
    </div>
  );
}
