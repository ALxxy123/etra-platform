'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchMentorDashboard, fetchProfile } from '../../lib/queries';
import { PageHeader, StatCard } from '../../components/ui/PageHeader';

export default function MentorDashboard() {
  const { data } = useQuery({ queryKey: ['profile'], queryFn: fetchProfile });
  const dashboard = useQuery({
    queryKey: ['mentor-dashboard'],
    queryFn: fetchMentorDashboard,
  });

  return (
    <>
      <PageHeader
        title="لوحة المرشد"
        subtitle={data ? `مرحباً ${data.fullName}` : undefined}
      />
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <StatCard
          label="طلابي"
          value={dashboard.data?.totalStudents ?? 0}
          icon="users"
        />
        <StatCard
          label="تسليمات معلقة"
          value={dashboard.data?.pendingSubmissions ?? 0}
          icon="clipboard-list"
        />
        <StatCard
          label="تمت مراجعتها"
          value={dashboard.data?.reviewedSubmissions ?? 0}
          icon="check-circle"
        />
      </div>
    </>
  );
}
