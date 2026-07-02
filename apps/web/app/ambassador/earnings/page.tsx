'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchAmbassadorPayouts } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function AmbassadorEarningsPage() {
  const { data = [], isLoading } = useQuery({
    queryKey: ['ambassador-payouts'],
    queryFn: fetchAmbassadorPayouts,
  });

  return (
    <>
      <PageHeader title="الأرباح" subtitle="دفعات التحويل المرتبطة بحسابك" />
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل...</p>
      ) : data.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لا توجد دفعات أرباح بعد.</p>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {data.map((payout) => (
            <article
              key={payout.id}
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-card)',
                padding: '1rem',
              }}
            >
              <strong>{payout.amount} {payout.currency}</strong>
              <p style={{ color: 'var(--text-muted)', margin: '6px 0 0' }}>
                {payout.status} {payout.reference ? `· ${payout.reference}` : ''}
              </p>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
