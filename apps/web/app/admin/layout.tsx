'use client';

import type { ReactNode } from 'react';
import { RequireAuth } from '../../components/dashboard/RequireAuth';
import { DashboardShell } from '../../components/dashboard/DashboardShell';

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth role="ADMIN">
      <DashboardShell role="ADMIN">{children}</DashboardShell>
    </RequireAuth>
  );
}
