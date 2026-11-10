'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { config as zodConfig } from 'zod';
import { AppErrorBoundary } from '../components/AppErrorBoundary';
import { identifyUser, initAnalytics } from '../lib/analytics';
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
      // الزائر المجهول لا يُعاد ضبطه عند كل تحميل، وإلا انقطع قمعه
      if ((user?.id ?? null) === identified) return;
      // تبديل الحساب من دون تسجيل خروج وسيط يحتاج هوية مجهولة جديدة؛ وإلا
      // قد تُنسب الأحداث اللاحقة إلى الشخص السابق قبل أن يدمجها PostHog.
      if (identified && user?.id) {
        identifyForMonitoring(null);
        identifyUser(null);
      }
      identified = user?.id ?? null;
      identifyForMonitoring(user);
      identifyUser(user);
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
