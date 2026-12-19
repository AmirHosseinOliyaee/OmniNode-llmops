'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { SpanDetailInspector } from '@/components/traces/span-detail-inspector';
import {
  TRACE_STATUS_LABEL,
  TRACE_STATUS_VARIANT,
  TraceGanttWaterfall,
} from '@/components/traces/trace-gantt-waterfall';
import { formatRelativeTime } from '@/lib/utils/formatters';
import { useFleetStore } from '@/store/use-fleet-store';
import { useTraceStore } from '@/store/use-trace-store';

function DetailSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading trace">
      <div className="h-7 w-40 rounded bg-surface-subtle" />
      <div className="h-[520px] rounded-lg border border-hairline bg-surface" />
    </div>
  );
}

export interface TraceDetailViewProps {
  readonly traceId: string;
}

/**
 * Client-side standalone trace workspace: resolves the trace from the store,
 * loads it from IndexedDB when needed and renders the full-width waterfall.
 */
export function TraceDetailView({ traceId }: TraceDetailViewProps) {
  const traces = useTraceStore((state) => state.traces);
  const activeTraceId = useTraceStore((state) => state.activeTraceId);
  const selectTrace = useTraceStore((state) => state.selectTrace);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([
      useTraceStore.getState().loadTraces(),
      useFleetStore.getState().loadFleetData(),
    ])
      .catch((error: unknown) => {
        console.error('[omninode] failed to load trace detail', error);
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const trace = useMemo(
    () => traces.find((candidate) => candidate.id === traceId) ?? null,
    [traces, traceId],
  );

  useEffect(() => {
    if (trace !== null && activeTraceId !== trace.id) {
      selectTrace(trace.id);
    }
  }, [trace, activeTraceId, selectTrace]);

  const backLink = (
    <Link
      href="/traces"
      className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary transition-colors hover:text-ink"
    >
      <ArrowLeft className="size-3.5 text-ink-muted" aria-hidden="true" />
      Back to Agent Traces
    </Link>
  );

  if (isLoading && traces.length === 0) {
    return <DetailSkeleton />;
  }

  if (trace === null) {
    return (
      <div className="space-y-4">
        {backLink}
        <div className="flex h-[360px] flex-col items-center justify-center rounded-lg border border-dashed border-hairline bg-surface px-6 text-center">
          <AlertTriangle className="size-5 text-status-degraded" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-semibold tracking-[-0.02em] text-ink">
            Trace not found
          </h1>
          <p className="mt-1 max-w-sm break-all font-mono text-xs leading-relaxed text-ink-muted">
            {traceId}
          </p>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-muted">
            The trace may have aged out of the local buffer. Open the traces index to pick another
            session.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <header className="space-y-2.5">
        {backLink}
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
            Trace detail
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="truncate text-lg font-semibold leading-tight tracking-[-0.02em] text-ink">
              {trace.sessionName}
            </h1>
            <Badge variant={TRACE_STATUS_VARIANT[trace.overallStatus]} dot>
              {TRACE_STATUS_LABEL[trace.overallStatus]}
            </Badge>
          </div>
          <p className="mt-1.5 font-mono text-xs tabular-nums text-ink-secondary">
            {trace.id} · {trace.rootAgentName} · {formatRelativeTime(trace.startedAt)}
          </p>
        </div>
      </header>

      <TraceGanttWaterfall trace={trace} />

      <SpanDetailInspector />
    </div>
  );
}
