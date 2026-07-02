'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fetchAdminUsers } from '../../../lib/queries';
import { PageHeader } from '../../../components/ui/PageHeader';

const ROLES = ['', 'STUDENT', 'MENTOR', 'AMBASSADOR', 'ADMIN'];
const ROLE_LABEL: Record<string, string> = {
  '': 'الكل',
  STUDENT: 'طلاب',
  MENTOR: 'مرشدون',
  AMBASSADOR: 'سفراء',
  ADMIN: 'إداريون',
};

export default function AdminUsersPage() {
  const [role, setRole] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['admin-users', role],
    queryFn: () => fetchAdminUsers(role || undefined),
  });

  return (
    <>
      <PageHeader title="المستخدمون" />
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {ROLES.map((r) => (
          <button
            key={r}
            onClick={() => setRole(r)}
            style={{
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-pill)',
              padding: '6px 14px',
              cursor: 'pointer',
              background: role === r ? 'var(--color-primary)' : 'transparent',
              color: role === r ? 'var(--text-on-primary)' : 'var(--text-secondary)',
            }}
          >
            {ROLE_LABEL[r]}
          </button>
        ))}
      </div>
      {isLoading ? (
        <p style={{ color: 'var(--text-muted)' }}>جارٍ التحميل…</p>
      ) : (
        <div
          style={{
            background: 'var(--bg-card)',
            borderRadius: 'var(--radius-card)',
            boxShadow: 'var(--shadow-card)',
            overflow: 'hidden',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--bg-table-header)', textAlign: 'start' }}>
                <Th>الاسم</Th>
                <Th>البريد</Th>
                <Th>الدور</Th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((u) => (
                <tr key={u.id} style={{ borderTop: '1px solid var(--border-default)' }}>
                  <Td>{u.fullName}</Td>
                  <Td>{u.email}</Td>
                  <Td>{u.role}</Td>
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
  return <th style={{ padding: '10px 14px', textAlign: 'start', fontSize: 'var(--fs-small)' }}>{children}</th>;
}
function Td({ children }: { children: React.ReactNode }) {
  return <td style={{ padding: '10px 14px' }}>{children}</td>;
}
