'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchAmbassadorDashboard } from '../../lib/queries';
import { PageHeader, StatCard } from '../../components/ui/PageHeader';

export default function AmbassadorDashboard() {
  const { data, isLoading } = useQuery({
    queryKey: ['ambassador-dashboard'],
    queryFn: fetchAmbassadorDashboard,
  });

  return (
    <>
      <PageHeader title="لوحة السفير" subtitle="إحالاتك وأرباحك" />
      {isLoading || !data ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : (
        <>
          <div
            style={{
              background: 'var(--bg-tag-purple)',
              borderRadius: 'var(--radius-card)',
              padding: '1rem 1.25rem',
              marginBottom: 20,
              display: 'inline-block',
            }}
          >
            <span style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-small)' }}>
              كود الإحالة الخاص بك:
            </span>{' '}
            <strong style={{ color: 'var(--color-primary)', fontSize: 'var(--fs-h4)' }}>
              {data.code}
            </strong>
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <StatCard label="إجمالي المشتركين" value={data.totalReferrals} icon="users" />
            <StatCard label="نشط" value={data.activeReferrals} icon="check-circle" />
            <StatCard label="ملغى" value={data.cancelledReferrals} icon="user-x" />
            <StatCard
              label="أرباح مستحقة"
              value={`${data.pendingEarnings} ﷼`}
              icon="clock"
            />
            <StatCard
              label="أرباح مدفوعة"
              value={`${data.paidEarnings} ﷼`}
              icon="wallet"
            />
          </div>
        </>
      )}
    </>
  );
}
