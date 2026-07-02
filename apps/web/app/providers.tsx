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
    void refreshSession().then((session) => {
      if (session) setSession(session.user, session.accessToken);
    });
  }, [setSession]);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
