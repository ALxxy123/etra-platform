'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

export default function NotificationsPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: fetchNotifications,
  });

  const readOne = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const readAll = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const items = data?.items ?? [];

  return (
    <>
      <PageHeader title="الإشعارات" />
      <button
        onClick={() => readAll.mutate()}
        style={{
          border: '1px solid var(--border-default)',
          background: 'transparent',
          borderRadius: 'var(--radius-button)',
          padding: '6px 14px',
          cursor: 'pointer',
          marginBottom: 16,
          color: 'var(--text-secondary)',
        }}
      >
        تعليم الكل كمقروء
      </button>
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : items.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>لا توجد إشعارات.</p>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {items.map((n) => (
            <div
              key={n.id}
              onClick={() => !n.isRead && readOne.mutate(n.id)}
              style={{
                background: n.isRead ? 'var(--bg-card)' : 'var(--bg-tag-purple)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                padding: '0.9rem 1.1rem',
                cursor: n.isRead ? 'default' : 'pointer',
              }}
            >
              <strong>{n.title}</strong>
              <div style={{ fontSize: 'var(--fs-small)', color: 'var(--text-muted)' }}>
                {n.message}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
