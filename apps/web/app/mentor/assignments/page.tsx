'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchPendingSubmissions } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function MentorAssignmentsPage() {
  const { data = [], isLoading } = useQuery({
    queryKey: ['pending-submissions'],
    queryFn: fetchPendingSubmissions,
  });

  return (
    <>
      <PageHeader title="الواجبات" subtitle="التسليمات التي تنتظر المراجعة" />
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل...</p>
      ) : data.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لا توجد تسليمات معلقة.</p>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {data.map((submission) => (
            <article
              key={submission.id}
              style={{
                background: 'var(--bg-card)',
                borderRadius: 'var(--radius-card)',
                padding: '1rem',
                border: '1px solid var(--border-default)',
              }}
            >
              <strong>{submission.assignment.title}</strong>
              <p style={{ margin: '6px 0 0', color: 'var(--text-muted)' }}>
                {submission.student.fullName} · {submission.status}
              </p>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
