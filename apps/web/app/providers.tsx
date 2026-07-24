'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { refreshSession } from '../lib/auth-api';
import { useAuthStore } from '../store/auth.store';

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
      if (session) setSession(session.user, session.accessToken);
    });
  }, [setSession]);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
