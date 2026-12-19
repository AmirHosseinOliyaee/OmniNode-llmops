import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Provider Fleet',
  description:
    'API credentials, quota ceilings and 24-hour latency across DeepSeek, OpenAI, Anthropic, Google and Groq.',
  alternates: { canonical: '/fleet' },
};

export default function FleetLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
