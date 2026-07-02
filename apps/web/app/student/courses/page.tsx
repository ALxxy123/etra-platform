'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  enrollInCourse,
  fetchCourses,
  payForCourse,
  type CourseDto,
} from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function CoursesCatalogPage() {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ['catalog'],
    queryFn: fetchCourses,
  });

  const enroll = useMutation({
    mutationFn: enrollInCourse,
    onSuccess: () => {
      setMsg('تم التسجيل بنجاح');
      qc.invalidateQueries({ queryKey: ['my-courses'] });
    },
    onError: () => setMsg('تعذّر التسجيل (قد تكون مسجّلاً مسبقاً أو الدورة مدفوعة).'),
  });

  const buy = useMutation({
    mutationFn: payForCourse,
    onSuccess: (res) => {
      window.location.href = res.paymentUrl;
    },
    onError: () => setMsg('تعذّر بدء الدفع. حاول مرة أخرى بعد قليل.'),
  });

  const items = data?.items ?? [];

  return (
    <>
      <PageHeader title="تصفّح الدورات" subtitle="اكتشف دورات إترا" />
      {msg && (
        <p style={{ color: 'var(--color-primary)', fontSize: 'var(--fs-small)' }}>{msg}</p>
      )}
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : items.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لا توجد دورات منشورة حالياً.</p>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: 16,
          }}
        >
          {items.map((c: CourseDto) => (
            <div
              key={c.id}
              style={{
                background: 'var(--bg-card)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div
                style={{
                  height: 120,
                  background: c.thumbnailUrl
                    ? `url(${c.thumbnailUrl}) center/cover`
                    : 'var(--bg-section-gray)',
                }}
              />
              <div style={{ padding: '1rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
                <h3 style={{ margin: 0, fontSize: 'var(--fs-h4)' }}>{c.title}</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-small)', flex: 1 }}>
                  {c.shortDescription ?? ''}
                </p>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ color: 'var(--color-primary)' }}>
                    {c.isFree ? 'مجاني' : `${c.price} ﷼`}
                  </strong>
                  <button
                    onClick={() => (c.isFree ? enroll.mutate(c.id) : buy.mutate(c.id))}
                    disabled={enroll.isPending || buy.isPending}
                    style={{
                      border: 'none',
                      borderRadius: 'var(--radius-button)',
                      background: 'var(--color-primary)',
                      color: 'var(--text-on-primary)',
                      padding: '6px 14px',
                      cursor: 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    {c.isFree ? 'سجّل' : 'اشترِ'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
