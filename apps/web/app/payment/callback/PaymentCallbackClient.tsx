'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Icon } from '../../../prototype/components/Icon/Icon';

export function PaymentCallbackClient() {
  const params = useSearchParams();
  const status = params.get('status');
  const paymentId = params.get('paymentId');
  const paid = status === 'paid';
  const failed = status === 'failed';

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--bg-section-gray)',
        padding: '1.5rem',
      }}
    >
      <section
        style={{
          width: 'min(100%, 520px)',
          background: 'var(--bg-card)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-card)',
          boxShadow: 'var(--shadow-card)',
          padding: '2rem',
          textAlign: 'center',
        }}
      >
        <span
          style={{
            width: 56,
            height: 56,
            display: 'inline-grid',
            placeItems: 'center',
            borderRadius: '50%',
            background: paid ? 'var(--bg-tag-green)' : 'var(--bg-tag-red)',
            color: paid ? 'var(--color-success)' : 'var(--color-error)',
            marginBottom: 16,
          }}
        >
          <Icon name={paid ? 'check-circle' : 'x-circle'} size={28} />
        </span>
        <h1 style={{ margin: 0, fontSize: 'var(--fs-h2)' }}>
          {paid ? 'تم تأكيد الدفع' : failed ? 'تعذر الدفع' : 'بانتظار تأكيد الدفع'}
        </h1>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.8 }}>
          {paid
            ? 'تم تفعيل العملية بنجاح. يمكنك العودة إلى لوحتك ومتابعة التعلم.'
            : failed
              ? 'لم تكتمل عملية الدفع. يمكنك المحاولة مرة أخرى من صفحة الاشتراك.'
              : 'إذا أكملت الدفع من بوابة خارجية فقد يحتاج التأكيد لحظات قليلة.'}
        </p>
        {paymentId && (
          <p style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-xs)' }}>
            رقم العملية: {paymentId}
          </p>
        )}
        <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap', marginTop: 20 }}>
          <Link
            href="/student"
            style={{
              padding: '10px 16px',
              borderRadius: 'var(--radius-button)',
              background: 'var(--color-primary)',
              color: 'var(--text-on-primary)',
              fontWeight: 'var(--fw-bold)',
            }}
          >
            لوحة الطالب
          </Link>
          <Link
            href="/pricing"
            style={{
              padding: '10px 16px',
              borderRadius: 'var(--radius-button)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
              fontWeight: 'var(--fw-bold)',
            }}
          >
            الاشتراكات
          </Link>
        </div>
      </section>
    </main>
  );
}
