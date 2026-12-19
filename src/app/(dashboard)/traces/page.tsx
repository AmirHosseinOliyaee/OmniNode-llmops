'use client';

import { useEffect, useMemo, useState } from 'react';
import { GitBranch } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SpanDetailInspector } from '@/components/traces/span-detail-inspector';
import { TraceFilterBar } from '@/components/traces/trace-filter-bar';
import {
  TRACE_STATUS_LABEL,
  TRACE_STATUS_VARIANT,
  TraceGanttWaterfall,
} from '@/components/traces/trace-gantt-waterfall';
import { cn } from '@/lib/utils/cn';
import {
  formatCompactNumber,
  formatCurrency,
  formatLatency,
  formatRelativeTime,
} from '@/lib/utils/formatters';
import { filterTraces } from '@/lib/utils/trace-filters';
import { useFleetStore } from '@/store/use-fleet-store';
import { useTraceStore } from '@/store/use-trace-store';

function TracesSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading traces">
      <div className="h-7 w-48 rounded bg-surface-subtle" />
      <div className="h-[52px] rounded-lg border border-hairline bg-surface" />
      <div className="grid gap-4 lg:grid-cols-[350px_minmax(0,1fr)]">
        <div className="h-[520px] rounded-lg border border-hairline bg-surface" />
        <div className="h-[520px] rounded-lg border border-hairline bg-surface" />
      </div>
    </div>
  );
}

/**
 * Route 2: agent trace explorer. Filter bar on top, a scrollable trace list on
 * the left and the selected trace waterfall on the right.
 */
export default function TracesPage() {
  const traces = useTraceStore((state) => state.traces);
  const activeTraceId = useTraceStore((state) => state.activeTraceId);
  const statusFilter = useTraceStore((state) => state.statusFilter);
  const searchQuery = useTraceStore((state) => state.searchQuery);
  const rootAgentFilter = useTraceStore((state) => state.rootAgentFilter);
  const minLatencyMs = useTraceStore((state) => state.minLatencyMs);
  const selectTrace = useTraceStore((state) => state.selectTrace);
  const setStatusFilter = useTraceStore((state) => state.setStatusFilter);
  const setSearchQuery = useTraceStore((state) => state.setSearchQuery);
  const setRootAgentFilter = useTraceStore((state) => state.setRootAgentFilter);
  const setMinLatencyMs = useTraceStore((state) => state.setMinLatencyMs);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([
      useTraceStore.getState().loadTraces(),
      useFleetStore.getState().loadFleetData(),
    ])
      .catch((error: unknown) => {
        console.error('[omninode] failed to load traces', error);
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

  const filteredTraces = useMemo(
    () =>
      filterTraces(traces, {
        status: statusFilter,
        searchQuery,
        rootAgentName: rootAgentFilter,
        minLatencyMs,
      }),
    [traces, statusFilter, searchQuery, rootAgentFilter, minLatencyMs],
  );

  const activeTrace = useMemo(
    () =>
      filteredTraces.find((trace) => trace.id === activeTraceId) ??
      filteredTraces[0] ??
      null,
    [filteredTraces, activeTraceId],
  );

  useEffect(() => {
    if (filteredTraces.length === 0) {
      return;
    }
    const stillVisible = filteredTraces.some((trace) => trace.id === activeTraceId);
    if (!stillVisible) {
      selectTrace(filteredTraces[0].id);
    }
  }, [filteredTraces, activeTraceId, selectTrace]);

  const clearFilters = (): void => {
    setStatusFilter('ALL');
    setSearchQuery('');
    setRootAgentFilter(null);
    setMinLatencyMs(0);
  };

  if (isLoading && traces.length === 0) {
    return <TracesSkeleton />;
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
            Observability
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-semibold leading-tight tracking-[-0.02em] text-ink">
              Agent Traces
            </h1>
            <Badge variant="neutral" mono>
              {traces.length} traces
            </Badge>
          </div>
          <p className="mt-1.5 text-xs text-ink-secondary">
            Parent-child span waterfalls, per-step token cost and the exact millisecond a
            fallback engaged.
          </p>
        </div>
      </header>

      <TraceFilterBar />

      <div className="grid gap-4 lg:grid-cols-[350px_minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-hairline bg-surface shadow-[0_1px_2px_rgba(16,18,22,0.04)] dark:shadow-none">
          <div className="flex items-center justify-between gap-2 border-b border-hairline px-3 py-2">
            <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
              Sessions
            </p>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              {filteredTraces.length} / {traces.length}
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto lg:max-h-[calc(100vh-18rem)]">
            {filteredTraces.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <GitBranch className="mx-auto size-4 text-ink-muted" aria-hidden="true" />
                <p className="mt-2 text-xs font-medium text-ink">No traces match</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Clear the search or status filter, or simulate a failover trace to generate one.
                </p>
                <Button variant="secondary" size="sm" className="mt-3" onClick={clearFilters}>
                  Clear filters
                </Button>
              </div>
            ) : (
              <ul>
                {filteredTraces.map((trace) => {
                  const isActive = activeTrace !== null && trace.id === activeTrace.id;

                  return (
                    <li key={trace.id}>
                      <button
                        type="button"
                        onClick={() => selectTrace(trace.id)}
                        aria-current={isActive ? 'true' : undefined}
                        className={cn(
                          'relative flex w-full flex-col gap-1.5 border-b border-hairline px-3 py-2.5 text-left transition-colors duration-100 last:border-b-0',
                          isActive ? 'bg-accent-soft/50' : 'hover:bg-surface-subtle/60',
                        )}
                      >
                        {isActive ? (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 w-[2px] bg-accent"
                          />
                        ) : null}
                        <span className="flex items-start justify-between gap-2">
                          <span className="min-w-0 truncate text-xs font-medium text-ink">
                            {trace.sessionName}
                          </span>
                          <Badge
                            variant={TRACE_STATUS_VARIANT[trace.overallStatus]}
                            className="shrink-0"
                          >
                            {TRACE_STATUS_LABEL[trace.overallStatus]}
                          </Badge>
                        </span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                          <span className="text-ink-secondary">{trace.rootAgentName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatRelativeTime(trace.startedAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatLatency(trace.totalDurationMs)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatCurrency(trace.totalCostUsd)}
                          </span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="font-mono text-xs tabular-nums text-ink-muted">
                            {formatCompactNumber(trace.totalTokens)} tok · {trace.spans.length} spans
                          </span>
                          {trace.fallbackCount > 0 ? (
                            <Badge variant="degraded" mono className="px-1.5 py-0 text-xs">
                              {trace.fallbackCount} fallback
                            </Badge>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="min-w-0">
          {activeTrace === null ? (
            <div className="flex h-[420px] flex-col items-center justify-center rounded-lg border border-dashed border-hairline bg-surface px-6 text-center">
              <GitBranch className="size-5 text-ink-muted" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-ink">Select a trace</p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-muted">
                Pick a session on the left to inspect its span waterfall, or simulate a failover
                trace to see a fresh recovery timeline.
              </p>
            </div>
          ) : (
            <TraceGanttWaterfall trace={activeTrace} className="h-full" />
          )}
        </div>
      </div>

      <SpanDetailInspector />
    </div>
  );
}
