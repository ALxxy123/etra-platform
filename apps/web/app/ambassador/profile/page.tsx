'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchProfile } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function AmbassadorProfilePage() {
  const { data } = useQuery({ queryKey: ['profile'], queryFn: fetchProfile });

  return (
    <>
      <PageHeader title="الملف الشخصي" />
      <section style={{ background: 'var(--bg-card)', borderRadius: 'var(--radius-card)', padding: '1.5rem' }}>
        <h2 style={{ marginTop: 0 }}>{data?.fullName ?? '...'}</h2>
        <p style={{ color: 'var(--text-muted)' }}>{data?.email}</p>
        <p style={{ color: 'var(--text-muted)' }}>الدور: سفير</p>
      </section>
    </>
  );
}
