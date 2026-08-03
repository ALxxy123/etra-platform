'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AppErrorBoundary } from '../components/AppErrorBoundary';
import { refreshSession } from '../lib/auth-api';
import { identifyUser, initAnalytics } from '../lib/analytics';
import { identifyForMonitoring, initErrorMonitoring } from '../lib/observability';
import { useAuthStore } from '../store/auth.store';

// خارج المكوّن عمداً: يبدأ الرصد لحظة تحميل الحزمة، فيلتقط حتى أخطاء أول رسم
// (وهي تحديداً الأخطاء التي تُفرِغ الشاشة قبل أن يعمل أي useEffect).
initErrorMonitoring();
initAnalytics();

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 },
        },
      }),
  );
  const setSession = useAuthStore((s) => s.setSession);
  const bootstrapped = useRef(false);

  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;

    // الزائر المجهول ليس لديه كوكي تجديد؛ محاولة الاستعادة له تعني طلب 401
    // لكل زيارة (وضغطاً على حدّ المعدّل بلا فائدة). نجرّب فقط لمن سبق أن سجّل دخوله.
    const hasStoredSession =
      typeof window !== 'undefined' &&
      (sessionStorage.getItem('etra-auth') === '1' ||
        localStorage.getItem('etra-role') !== null);
    if (!hasStoredSession) return;

    void refreshSession().then((session) => {
      if (!session) return;
      setSession(session.user, session.accessToken);
      identifyForMonitoring(session.user);
      identifyUser(session.user);
    });
  }, [setSession]);

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </AppErrorBoundary>
  );
}
