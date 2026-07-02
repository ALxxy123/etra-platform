'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import type { Role } from '@etra/constants';
import { NAV_BY_ROLE } from '../../lib/nav';
import { useAuth } from '../../hooks/useAuth';

export function DashboardShell({
  role,
  children,
}: {
  role: Role;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const nav = NAV_BY_ROLE[role];

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-section-gray)' }}>
      <aside
        style={{
          width: 'var(--sidebar-width)',
          background: 'var(--bg-sidebar)',
          borderInlineStart: '1px solid var(--border-default)',
          padding: '1.5rem 1rem',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        <div
          style={{
            fontWeight: 'var(--fw-extrabold)',
            fontSize: 'var(--fs-h3)',
            color: 'var(--color-primary)',
            marginBottom: 24,
            paddingInline: 8,
          }}
        >
          إترا
        </div>
        {nav.map((item) => {
          const active =
            item.to === `/${role.toLowerCase()}`
              ? pathname === item.to
              : pathname.startsWith(item.to);
          return (
            <Link
              key={item.to}
              href={item.to}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 12px',
                borderRadius: 'var(--radius-button)',
                color: active ? 'var(--text-on-primary)' : 'var(--text-secondary)',
                background: active ? 'var(--color-primary)' : 'transparent',
                fontWeight: active ? 600 : 500,
              }}
            >
              <span>{item.icon}</span>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </aside>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <header
          style={{
            height: 'var(--topbar-height)',
            background: 'var(--bg-topbar)',
            borderBottom: '1px solid var(--border-default)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 1.5rem',
          }}
        >
          <span style={{ color: 'var(--text-muted)' }}>
            مرحباً، {user?.fullName ?? ''}
          </span>
          <button
            onClick={() => logout.mutate()}
            style={{
              border: '1px solid var(--border-default)',
              background: 'transparent',
              borderRadius: 'var(--radius-button)',
              padding: '6px 14px',
              cursor: 'pointer',
              color: 'var(--text-secondary)',
            }}
          >
            خروج
          </button>
        </header>
        <main style={{ padding: '1.5rem', flex: 1 }}>{children}</main>
      </div>
    </div>
  );
}
