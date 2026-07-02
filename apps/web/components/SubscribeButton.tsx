'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { subscribe } from '../lib/queries';
import { useAuthStore } from '../store/auth.store';

export function SubscribeButton({
  plan,
}: {
  plan: 'MONTHLY' | 'YEARLY';
}) {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const [msg, setMsg] = useState<string | null>(null);

  const go = useMutation({
    mutationFn: () => subscribe(plan),
    onSuccess: (res) => {
      window.location.href = res.paymentUrl;
    },
    onError: () => setMsg('تعذّر بدء الاشتراك. حاول مرة أخرى بعد قليل.'),
  });

  return (
    <>
      <button
        onClick={() => {
          if (!accessToken) {
            router.push('/register');
            return;
          }
          go.mutate();
        }}
        disabled={go.isPending}
        style={{
          width: '100%',
          marginTop: 16,
          padding: '12px',
          border: 'none',
          borderRadius: 'var(--radius-button)',
          background: 'var(--color-gradient)',
          color: 'var(--text-on-primary)',
          fontWeight: 'var(--fw-bold)',
          cursor: 'pointer',
        }}
      >
        {go.isPending ? '...' : 'اشترك الآن'}
      </button>
      {msg && (
        <p style={{ color: 'var(--color-error)', fontSize: 'var(--fs-xs)', marginTop: 8 }}>
          {msg}
        </p>
      )}
    </>
  );
}
