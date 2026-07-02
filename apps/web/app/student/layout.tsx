'use client';

import type { ReactNode } from 'react';
import { RequireAuth } from '../../components/dashboard/RequireAuth';
import { DashboardShell } from '../../components/dashboard/DashboardShell';

export default function StudentLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth role="STUDENT">
      <DashboardShell role="STUDENT">{children}</DashboardShell>
    </RequireAuth>
  );
}
