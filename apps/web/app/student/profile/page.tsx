'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchProfile } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function ProfilePage() {
  const { data, isLoading } = useQuery({
    queryKey: ['profile'],
    queryFn: fetchProfile,
  });

  return (
    <>
      <PageHeader title="الملف الشخصي" />
      {isLoading || !data ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : (
        <div
          style={{
            background: 'var(--bg-card)',
            borderRadius: 'var(--radius-card)',
            boxShadow: 'var(--shadow-card)',
            padding: '1.5rem',
            maxWidth: 480,
          }}
        >
          <Row label="الاسم" value={data.fullName} />
          <Row label="البريد" value={data.email} />
          <Row label="الجوال" value={data.phone ?? '—'} />
          <Row label="الدور" value={data.role} />
        </div>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        padding: '10px 0',
        borderBottom: '1px solid var(--border-default)',
      }}
    >
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
