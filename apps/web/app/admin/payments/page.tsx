'use client';

import { useQuery } from '@tanstack/react-query';
import {
  fetchAdminPaymentSummary,
  fetchAdminPayments,
} from '../../../lib/queries';
import { PageHeader, StatCard } from '../../../components/ui/PageHeader';

export default function AdminPaymentsPage() {
  const summary = useQuery({
    queryKey: ['admin-payment-summary'],
    queryFn: fetchAdminPaymentSummary,
  });
  const payments = useQuery({
    queryKey: ['admin-payments'],
    queryFn: fetchAdminPayments,
  });

  return (
    <>
      <PageHeader title="المدفوعات" subtitle="متابعة عمليات الدفع والاشتراكات" />
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
        <StatCard label="إيراد الشهر" value={`${summary.data?.monthRevenue ?? 0} ر.س`} icon="wallet" />
        <StatCard label="عمليات مدفوعة" value={summary.data?.paidCount ?? 0} icon="check-circle" />
        <StatCard label="معلقة" value={summary.data?.pendingCount ?? 0} icon="clock" />
      </div>
      {payments.isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل...</p>
      ) : (
        <div style={{ background: 'var(--bg-card)', borderRadius: 'var(--radius-card)', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--bg-table-header)' }}>
                <Th>المستخدم</Th>
                <Th>النوع</Th>
                <Th>المزود</Th>
                <Th>الحالة</Th>
                <Th>المبلغ</Th>
              </tr>
            </thead>
            <tbody>
              {(payments.data ?? []).map((p) => (
                <tr key={p.id} style={{ borderTop: '1px solid var(--border-default)' }}>
                  <Td>{p.user.fullName}</Td>
                  <Td>{p.type}</Td>
                  <Td>{p.provider}</Td>
                  <Td>{p.status}</Td>
                  <Td>{p.amount} {p.currency}</Td>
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
