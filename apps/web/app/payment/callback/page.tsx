import { Suspense } from 'react';
import { PaymentCallbackClient } from './PaymentCallbackClient';

export default function PaymentCallbackPage() {
  return (
    <Suspense fallback={<PaymentFallback />}>
      <PaymentCallbackClient />
    </Suspense>
  );
}

function PaymentFallback() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--bg-section-gray)',
        color: 'var(--text-muted)',
      }}
    >
      جارٍ تحميل نتيجة الدفع...
    </main>
  );
}
