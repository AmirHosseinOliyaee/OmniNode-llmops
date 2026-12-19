import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { DashboardShell } from '@/components/layout/dashboard-shell';

export const metadata: Metadata = {
  title: 'Command Center',
  description:
    'Live token burn, cost velocity, rate-limit saturation and the active failover feed across the provider fleet.',
  alternates: { canonical: '/' },
};

export default function DashboardLayout({ children }: { readonly children: ReactNode }) {
  return <DashboardShell>{children}</DashboardShell>;
}
