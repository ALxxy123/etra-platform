'use client';

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import type { Role } from '@etra/constants';
import { useAuthStore } from '../../store/auth.store';

/**
 * حماية client-side: ينتظر استعادة الجلسة (في Providers)، ثم يوجّه لتسجيل
 * الدخول إن لم يكن مصادَقاً، أو للصفحة الرئيسية إن لم يطابق الدور المطلوب.
 */
export function RequireAuth({
  role,
  children,
}: {
  role: Role;
  children: ReactNode;
}) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);

  useEffect(() => {
    // مهلة بسيطة لإتاحة محاولة الـ refresh في Providers
    const t = setTimeout(() => {
      if (!useAuthStore.getState().accessToken) {
        router.replace('/login');
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [router]);

  if (!accessToken || !user) {
    return <CenteredMessage>جارٍ التحقق…</CenteredMessage>;
  }
  if (user.role !== role) {
    return <CenteredMessage>لا تملك صلاحية الوصول لهذه اللوحة</CenteredMessage>;
  }
  return <>{children}</>;
}

function CenteredMessage({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        minHeight: '60vh',
        display: 'grid',
        placeItems: 'center',
        color: 'var(--text-muted)',
      }}
    >
      {children}
    </div>
  );
}
