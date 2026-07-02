'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchMyCourses } from '../../lib/queries';
import { PageHeader, StatCard } from '../../components/ui/PageHeader';

export default function StudentDashboard() {
  const { data: courses = [], isLoading } = useQuery({
    queryKey: ['my-courses'],
    queryFn: fetchMyCourses,
  });

  const completed = courses.filter((c) => c.status === 'COMPLETED').length;
  const inProgress = courses.length - completed;

  return (
    <>
      <PageHeader title="لوحة الطالب" subtitle="نظرة سريعة على تقدّمك" />
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : (
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <StatCard label="دوراتي" value={courses.length} icon="book-open" />
          <StatCard label="قيد التقدّم" value={inProgress} icon="clock" />
          <StatCard label="مكتملة" value={completed} icon="check-circle" />
        </div>
      )}
    </>
  );
}
