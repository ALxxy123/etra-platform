'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import posthog from 'posthog-js';
import { useEffect, useState } from 'react';
import { config as zodConfig } from 'zod';
import { AppErrorBoundary } from '../components/AppErrorBoundary';
import { identifyForMonitoring, initErrorMonitoring } from '../lib/observability';
import {
  ETRA_AUTH_CHANGED,
  readBackendUser,
} from '../prototype/lib/cartStorage';

// zod 4 يسبر `Function("")` ليقرّر هل يُولّد مُحلّلات JIT. سياسة CSP عندنا بلا
// `'unsafe-eval'` فيمنعها المتصفح ويُطلق حدث مخالفة في كل صفحة (يلتقطه try/catch
// داخل zod فلا ينكسر شيء، لكن تقارير المخالفات تتلوّث). التعطيل الصريح يتخطّى
// المسبار؛ والتحقق على الواجهة صغير فلا خسارة تُذكر.
zodConfig({ jitless: true });

// خارج المكوّن عمداً: يبدأ الرصد لحظة تحميل الحزمة، فيلتقط حتى أخطاء أول رسم
// (وهي تحديداً الأخطاء التي تُفرِغ الشاشة قبل أن يعمل أي useEffect).
initErrorMonitoring();

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 },
        },
      }),
  );

  /*
   * لا تجديد للجلسة هنا. الخادم يدوّر كوكي التجديد عند كل نداء، فأي نداءَين
   * متزامنَين بالكوكي نفسه يفوز أحدهما ويُرفض الآخر بـ401. كان هذا المزوّد
   * يطلق تجديداً مستقلاً عند كل إقلاع فيسابق صفحة العودة من قوقل واستعادة
   * اللوحة — فيرى المستخدم «انتهت جلسة قوقل» أو يُطرد إلى الدخول وجلسته حيّة.
   * التجديد ملك `prototype/lib/backendClient` بقفله الواحد؛ وهنا نربط الرصد
   * والتحليلات بمن حفظت الواجهة جلسته فقط.
   */
  useEffect(() => {
    let identified: string | null = null;
    const sync = () => {
      const user = readBackendUser();
      const nextId = user?.id ?? null;
      // الزائر المجهول لا يُعاد ضبطه عند كل تحميل، وإلا انقطع قمعه.
      if (nextId === identified) return;

      identifyForMonitoring(user);
      if (!nextId) {
        if (identified) posthog.reset();
        identified = null;
        return;
      }

      // تبديل الحساب يمسح هوية الحساب السابق قبل ربط الجلسة الجديدة.
      if (identified) posthog.reset();
      posthog.identify(nextId, {
        email: user.email,
        name: user.fullName,
        role: user.role,
      });
      identified = nextId;
    };
    sync();
    window.addEventListener(ETRA_AUTH_CHANGED, sync);
    return () => window.removeEventListener(ETRA_AUTH_CHANGED, sync);
  }, []);

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </AppErrorBoundary>
  );
}
