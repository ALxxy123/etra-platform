'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchAdminCourses } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function AdminCoursesPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin-courses'],
    queryFn: fetchAdminCourses,
  });

  return (
    <>
      <PageHeader title="الدورات" subtitle="إدارة كل الدورات" />
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : (data?.items.length ?? 0) === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لا توجد دورات بعد.</p>
      ) : (
        <div
          style={{
            background: 'var(--bg-card)',
            borderRadius: 'var(--radius-card)',
            boxShadow: 'var(--shadow-card)',
            overflow: 'hidden',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--bg-table-header)' }}>
                <th style={{ padding: '10px 14px', textAlign: 'start' }}>العنوان</th>
                <th style={{ padding: '10px 14px', textAlign: 'start' }}>المستوى</th>
                <th style={{ padding: '10px 14px', textAlign: 'start' }}>السعر</th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((c) => (
                <tr key={c.id} style={{ borderTop: '1px solid var(--border-default)' }}>
                  <td style={{ padding: '10px 14px' }}>{c.title}</td>
                  <td style={{ padding: '10px 14px' }}>{c.level}</td>
                  <td style={{ padding: '10px 14px' }}>
                    {c.isFree ? 'مجاني' : `${c.price} ﷼`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
