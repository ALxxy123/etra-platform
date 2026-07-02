'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { fetchMyCourses } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function MyCoursesPage() {
  const { data: courses = [], isLoading } = useQuery({
    queryKey: ['my-courses'],
    queryFn: fetchMyCourses,
  });

  return (
    <>
      <PageHeader title="دوراتي" subtitle="كل الدورات المسجّل بها" />
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : courses.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لم تسجّل في أي دورة بعد.</p>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: 16,
          }}
        >
          {courses.map((c) => (
            <Link
              key={c.id}
              href={`/student/learn/${c.courseId}`}
              style={{
                background: 'var(--bg-card)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                overflow: 'hidden',
                color: 'inherit',
                display: 'block',
              }}
            >
              <div
                style={{
                  height: 120,
                  background: c.course.thumbnailUrl
                    ? `url(${c.course.thumbnailUrl}) center/cover`
                    : 'var(--color-gradient)',
                }}
              />
              <div style={{ padding: '1rem' }}>
                <h3 style={{ margin: 0, fontSize: 'var(--fs-h4)' }}>
                  {c.course.title}
                </h3>
                <div
                  style={{
                    marginTop: 12,
                    height: 8,
                    borderRadius: 999,
                    background: 'var(--border-default)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${c.progressPercent}%`,
                      height: '100%',
                      background: 'var(--color-gradient)',
                    }}
                  />
                </div>
                <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>
                  {c.progressPercent}% مكتمل
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
