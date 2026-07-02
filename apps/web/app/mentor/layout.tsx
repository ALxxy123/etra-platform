'use client';

import type { ReactNode } from 'react';
import { RequireAuth } from '../../components/dashboard/RequireAuth';
import { DashboardShell } from '../../components/dashboard/DashboardShell';

export default function MentorLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth role="MENTOR">
      <DashboardShell role="MENTOR">{children}</DashboardShell>
    </RequireAuth>
  );
}
