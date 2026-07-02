'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchAdminBlogPosts } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function AdminBlogPage() {
  const { data = [], isLoading } = useQuery({
    queryKey: ['admin-blog-posts'],
    queryFn: fetchAdminBlogPosts,
  });

  return (
    <>
      <PageHeader title="المدونة" subtitle="المقالات المنشورة والمسودات" />
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل...</p>
      ) : data.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لا توجد مقالات بعد.</p>
      ) : (
        <div style={{ background: 'var(--bg-card)', borderRadius: 'var(--radius-card)', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--bg-table-header)' }}>
                <Th>العنوان</Th>
                <Th>الحالة</Th>
                <Th>المشاهدات</Th>
                <Th>الكاتب</Th>
              </tr>
            </thead>
            <tbody>
              {data.map((post) => (
                <tr key={post.id} style={{ borderTop: '1px solid var(--border-default)' }}>
                  <Td>{post.title}</Td>
                  <Td>{post.status}</Td>
                  <Td>{post.viewCount}</Td>
                  <Td>{post.author?.fullName ?? 'غير محدد'}</Td>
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
