'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchMyCertificates } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Icon } from '../../../prototype/components/Icon/Icon';

export default function CertificatesPage() {
  const { data = [], isLoading } = useQuery({
    queryKey: ['certificates'],
    queryFn: fetchMyCertificates,
  });

  return (
    <>
      <PageHeader title="الشهادات" subtitle="شهادات إتمام الدورات" />
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : data.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>
          لا توجد شهادات بعد — أكمل دورة بنسبة 100% لتحصل على شهادتك.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {data.map((c) => (
            <div
              key={c.id}
              style={{
                background: 'var(--bg-card)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                padding: '1rem 1.25rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <strong style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon name="graduation-cap" size={18} style={{ color: 'var(--text-brand)' }} />
                  {c.course.title}
                </strong>
                <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>
                  رقم: {c.certificateNumber}
                </div>
              </div>
              {c.pdfUrl && (
                <a
                  href={c.pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--color-primary)', fontWeight: 600 }}
                >
                  تحميل
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
