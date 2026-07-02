'use client';

import type { ReactNode } from 'react';
import { RequireAuth } from '../../components/dashboard/RequireAuth';
import { DashboardShell } from '../../components/dashboard/DashboardShell';

export default function AmbassadorLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth role="AMBASSADOR">
      <DashboardShell role="AMBASSADOR">{children}</DashboardShell>
    </RequireAuth>
  );
}
