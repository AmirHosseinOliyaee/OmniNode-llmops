import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Agent Traces',
  description:
    'Inspect parent-child span waterfalls, per-step token cost and the exact millisecond a fallback engaged.',
  alternates: { canonical: '/traces' },
};

export default function TracesLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
