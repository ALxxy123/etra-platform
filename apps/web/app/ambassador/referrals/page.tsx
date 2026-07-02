'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchAmbassadorReferrals } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function AmbassadorReferralsPage() {
  const { data = [], isLoading } = useQuery({
    queryKey: ['ambassador-referrals'],
    queryFn: fetchAmbassadorReferrals,
  });

  return (
    <>
      <PageHeader title="الإحالات" subtitle="المشتركون عبر كودك" />
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل...</p>
      ) : data.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لا توجد إحالات بعد.</p>
      ) : (
        <div style={{ background: 'var(--bg-card)', borderRadius: 'var(--radius-card)', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--bg-table-header)' }}>
                <Th>المشترك</Th>
                <Th>الخطة</Th>
                <Th>الحالة</Th>
                <Th>العمولة</Th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid var(--border-default)' }}>
                  <Td>{r.subscription.user.fullName}</Td>
                  <Td>{r.subscription.plan}</Td>
                  <Td>{r.status}</Td>
                  <Td>{r.commissionAmount} ر.س</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th style={{ padding: '10px 14px', textAlign: 'start' }}>{children}</th>;
}
function Td({ children }: { children: React.ReactNode }) {
  return <td style={{ padding: '10px 14px' }}>{children}</td>;
}
