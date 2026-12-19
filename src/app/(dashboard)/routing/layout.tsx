import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Fallback Routing & Chaos Control',
  description:
    'Tier models, tune timeout budgets and prove deterministic failover under injected provider faults.',
  alternates: { canonical: '/routing' },
};

export default function RoutingLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
