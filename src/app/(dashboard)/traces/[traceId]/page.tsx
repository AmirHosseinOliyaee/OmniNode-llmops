import type { Metadata } from 'next';

import { TraceDetailView } from '@/components/traces/trace-detail-view';

/** This route owns all of its UI on the client, so it may block navigation. */
export const instant = false;

export const metadata: Metadata = {
  title: 'Trace Detail',
  description: 'Full-width span waterfall for a single agent session.',
};

interface TraceDetailPageProps {
  readonly params: Promise<{ readonly traceId: string }>;
}

/**
 * Deep-linkable single-trace route. Resolves the URL parameter on the server and
 * hands the id to the client view, which hydrates IndexedDB when opened cold.
 */
export default async function TraceDetailPage({ params }: TraceDetailPageProps) {
  const { traceId } = await params;

  return <TraceDetailView traceId={traceId} />;
}
