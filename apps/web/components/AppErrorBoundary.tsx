'use client';

import { ErrorBoundary } from '@sentry/react';

/**
 * حاجز أخطاء العرض. بدونه أي استثناء داخل شجرة React يُفرغ الصفحة كلها
 * فيرى المستخدم بياضاً بلا تفسير ولا مخرج — وهو أسوأ من رسالة خطأ صريحة.
 *
 * `ErrorBoundary` من Sentry يعمل بلا تهيئة أيضاً: إن لم يكن هناك DSN فهو
 * حاجز React عادي بلا إرسال، فلا يتغيّر شيء في التطوير المحلي.
 */
export function AppErrorBoundary({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary fallback={<ErrorFallback />}>{children}</ErrorBoundary>
  );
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
