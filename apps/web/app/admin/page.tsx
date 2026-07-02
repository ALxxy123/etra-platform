'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchAdminCourses, fetchAdminUsers } from '../../lib/queries';
import { PageHeader, StatCard } from '../../components/ui/PageHeader';

export default function AdminDashboard() {
  const users = useQuery({ queryKey: ['admin-users'], queryFn: () => fetchAdminUsers() });
  const courses = useQuery({ queryKey: ['admin-courses'], queryFn: fetchAdminCourses });

  return (
    <>
      <PageHeader title="لوحة الإدارة" subtitle="نظرة عامة على المنصة" />
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <StatCard label="المستخدمون" value={users.data?.total ?? '—'} icon="users" />
        <StatCard label="الدورات" value={courses.data?.total ?? '—'} icon="book-open" />
      </div>
    </>
  );
}
