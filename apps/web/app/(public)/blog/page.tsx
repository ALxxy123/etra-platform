'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchBlogPosts } from '../../../lib/queries';

export default function BlogPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['blog'],
    queryFn: fetchBlogPosts,
  });
  const posts = data?.items ?? [];

  return (
    <main style={{ maxWidth: 'var(--container-max)', margin: '0 auto', padding: '4rem 1.5rem' }}>
      <h1 style={{ fontSize: 'var(--fs-h1)', fontWeight: 'var(--fw-extrabold)' }}>المدونة</h1>
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : posts.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لا توجد مقالات منشورة بعد.</p>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
            gap: 24,
            marginTop: 24,
          }}
        >
          {posts.map((p) => (
            <article
              key={p.id}
              style={{
                background: 'var(--bg-card)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: 140,
                  background: p.coverImageUrl
                    ? `url(${p.coverImageUrl}) center/cover`
                    : 'var(--color-gradient)',
                }}
              />
              <div style={{ padding: '1rem' }}>
                <h3 style={{ margin: 0, fontSize: 'var(--fs-h4)' }}>{p.title}</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-small)' }}>
                  {p.excerpt ?? ''}
                </p>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
