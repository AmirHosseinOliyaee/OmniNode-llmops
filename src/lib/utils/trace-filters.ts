import type { AgentExecutionTrace } from '@/types/traces';

import type { TraceStatusFilter } from '@/store/use-trace-store';

/** A minimum-duration facet option for the trace list. */
export interface TraceLatencyOption {
  readonly value: number;
  readonly label: string;
}

export const TRACE_LATENCY_OPTIONS: readonly TraceLatencyOption[] = [
  { value: 0, label: 'All latencies' },
  { value: 1_000, label: '> 1s' },
  { value: 2_500, label: '> 2.5s' },
  { value: 5_000, label: '> 5s' },
];

/** Status tabs rendered by the filter bar, in display order. */
export const TRACE_STATUS_TABS: readonly { readonly value: TraceStatusFilter; readonly label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'SUCCESS', label: 'Success' },
  { value: 'PARTIAL_RECOVERY', label: 'Partial recovery' },
  { value: 'FAILED', label: 'Failed' },
];

export interface TraceFilterCriteria {
  readonly status: TraceStatusFilter;
  readonly searchQuery: string;
  readonly rootAgentName: string | null;
  readonly minLatencyMs: number;
}

const matchesSearch = (trace: AgentExecutionTrace, query: string): boolean => {
  if (query.length === 0) {
    return true;
  }
  return (
    trace.sessionName.toLowerCase().includes(query) ||
    trace.rootAgentName.toLowerCase().includes(query) ||
    trace.id.toLowerCase().includes(query)
  );
};

/**
 * Evaluates every facet except status so the filter bar can show live per-status
 * counts without the active status tab skewing its own numbers.
 */
const matchesFacets = (trace: AgentExecutionTrace, criteria: TraceFilterCriteria): boolean => {
  const query = criteria.searchQuery.trim().toLowerCase();

  if (!matchesSearch(trace, query)) {
    return false;
  }
  if (criteria.rootAgentName !== null && trace.rootAgentName !== criteria.rootAgentName) {
    return false;
  }
  return trace.totalDurationMs >= criteria.minLatencyMs;
};

/** Applies the full filter set (status included) to a trace collection. */
export function filterTraces(
  traces: readonly AgentExecutionTrace[],
  criteria: TraceFilterCriteria,
): readonly AgentExecutionTrace[] {
  return traces.filter(
    (trace) =>
      (criteria.status === 'ALL' || trace.overallStatus === criteria.status) &&
      matchesFacets(trace, criteria),
  );
}

/** Per-status counts for the tabs, honouring the search and facet filters. */
export function countTracesByStatus(
  traces: readonly AgentExecutionTrace[],
  criteria: TraceFilterCriteria,
): Readonly<Record<TraceStatusFilter, number>> {
  const facetMatched = traces.filter((trace) => matchesFacets(trace, criteria));

  return {
    ALL: facetMatched.length,
    SUCCESS: facetMatched.filter((trace) => trace.overallStatus === 'SUCCESS').length,
    PARTIAL_RECOVERY: facetMatched.filter((trace) => trace.overallStatus === 'PARTIAL_RECOVERY')
      .length,
    FAILED: facetMatched.filter((trace) => trace.overallStatus === 'FAILED').length,
  };
}

/** Distinct root agent names across the loaded traces, alphabetically sorted. */
export function collectRootAgentNames(
  traces: readonly AgentExecutionTrace[],
): readonly string[] {
  return Array.from(new Set(traces.map((trace) => trace.rootAgentName))).sort((left, right) =>
    left.localeCompare(right),
  );
}
