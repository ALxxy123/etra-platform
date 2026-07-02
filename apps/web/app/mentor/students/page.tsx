'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchMentorStudents } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function MentorStudentsPage() {
  const { data = [], isLoading } = useQuery({
    queryKey: ['mentor-students'],
    queryFn: fetchMentorStudents,
  });

  return (
    <>
      <PageHeader title="طلابي" subtitle="المتعلمون المرتبطون بإشرافك" />
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل...</p>
      ) : data.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لا يوجد طلاب مرتبطون بك بعد.</p>
      ) : (
        <Table
          rows={data.map((s) => [
            s.name,
            s.email,
            s.track,
            `${s.progress}%`,
            s.status,
          ])}
          headers={['الاسم', 'البريد', 'المسار', 'التقدم', 'الحالة']}
        />
      )}
    </>
  );
}

function Table({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div style={{ background: 'var(--bg-card)', borderRadius: 'var(--radius-card)', overflow: 'hidden' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ background: 'var(--bg-table-header)' }}>
            {headers.map((h) => (
              <th key={h} style={{ padding: '10px 14px', textAlign: 'start' }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.join('-')} style={{ borderTop: '1px solid var(--border-default)' }}>
              {row.map((cell) => (
                <td key={cell} style={{ padding: '10px 14px' }}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
