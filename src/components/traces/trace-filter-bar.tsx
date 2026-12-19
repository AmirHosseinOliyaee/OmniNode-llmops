'use client';

import { useCallback, useMemo, useState } from 'react';
import { FlaskConical, Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import type { SelectOption } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils/cn';
import {
  collectRootAgentNames,
  countTracesByStatus,
  TRACE_LATENCY_OPTIONS,
  TRACE_STATUS_TABS,
} from '@/lib/utils/trace-filters';
import { createSimulatedFailoverTrace } from '@/lib/db/seed';
import { useTraceStore } from '@/store/use-trace-store';

/**
 * Search, status tabs, root-agent and latency facets, plus the failover-trace
 * injector. All state lives in the trace store so the list and waterfall stay
 * in sync.
 */
export function TraceFilterBar() {
  const traces = useTraceStore((state) => state.traces);
  const statusFilter = useTraceStore((state) => state.statusFilter);
  const searchQuery = useTraceStore((state) => state.searchQuery);
  const rootAgentFilter = useTraceStore((state) => state.rootAgentFilter);
  const minLatencyMs = useTraceStore((state) => state.minLatencyMs);
  const setStatusFilter = useTraceStore((state) => state.setStatusFilter);
  const setSearchQuery = useTraceStore((state) => state.setSearchQuery);
  const setRootAgentFilter = useTraceStore((state) => state.setRootAgentFilter);
  const setMinLatencyMs = useTraceStore((state) => state.setMinLatencyMs);
  const injectSimulatedTrace = useTraceStore((state) => state.injectSimulatedTrace);
  const selectTrace = useTraceStore((state) => state.selectTrace);
  const { toast } = useToast();
  const [isSimulating, setIsSimulating] = useState(false);

  const criteria = useMemo(
    () => ({
      status: statusFilter,
      searchQuery,
      rootAgentName: rootAgentFilter,
      minLatencyMs,
    }),
    [statusFilter, searchQuery, rootAgentFilter, minLatencyMs],
  );

  const counts = useMemo(() => countTracesByStatus(traces, criteria), [traces, criteria]);
  const agentNames = useMemo(() => collectRootAgentNames(traces), [traces]);

  const agentOptions = useMemo<readonly SelectOption<string>[]>(
    () => [
      { value: '', label: 'All agents' },
      ...agentNames.map((agentName) => ({ value: agentName, label: agentName })),
    ],
    [agentNames],
  );

  const latencyOptions = useMemo<readonly SelectOption<number>[]>(
    () => TRACE_LATENCY_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
    [],
  );

  const handleSimulate = useCallback(() => {
    if (isSimulating) {
      return;
    }
    const trace = createSimulatedFailoverTrace(Date.now(), traces.length + 1);
    setStatusFilter('ALL');
    setSearchQuery('');
    setRootAgentFilter(null);
    setMinLatencyMs(0);
    setIsSimulating(true);
    void injectSimulatedTrace(trace)
      .then(() => {
        selectTrace(trace.id);
        toast({
          title: 'Failover trace simulated',
          description: `${trace.sessionName} injected into the trace list`,
          tone: 'nominal',
        });
      })
      .catch((error: unknown) => {
        console.error('[omninode] failed to inject simulated failover trace', error);
        toast({
          title: 'Simulation failed',
          description: 'The trace could not be saved to IndexedDB. Try again.',
          tone: 'critical',
        });
      })
      .finally(() => {
        setIsSimulating(false);
      });
  }, [
    isSimulating,
    traces.length,
    injectSimulatedTrace,
    selectTrace,
    setStatusFilter,
    setSearchQuery,
    setRootAgentFilter,
    setMinLatencyMs,
    toast,
  ]);

  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-hairline bg-surface px-3 py-2.5 shadow-[0_1px_2px_rgba(16,18,22,0.04)] dark:shadow-none">
      <div className="relative min-w-[200px] flex-1">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
          aria-hidden="true"
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search session, agent or trace id"
          aria-label="Search traces"
          className="h-8 w-full rounded-md border border-hairline bg-surface pl-8 pr-8 font-sans text-xs text-ink transition-all duration-150 placeholder:text-ink-muted hover:border-hairline-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {searchQuery.length > 0 ? (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="absolute right-1.5 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-[4px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div
        role="group"
        aria-label="Filter by trace status"
        className="flex items-center gap-0.5 rounded-md border border-hairline bg-surface-subtle p-0.5"
      >
        {TRACE_STATUS_TABS.map((tab) => {
          const isActive = statusFilter === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => setStatusFilter(tab.value)}
              aria-pressed={isActive}
              className={cn(
                'inline-flex h-6.5 items-center gap-1.5 rounded-[4px] px-2 text-xs font-medium transition-colors duration-150',
                isActive
                  ? 'border border-hairline bg-surface text-ink shadow-[0_1px_2px_rgba(16,18,22,0.04)] dark:shadow-none'
                  : 'border border-transparent text-ink-muted hover:text-ink',
              )}
            >
              {tab.label}
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                {counts[tab.value]}
              </span>
            </button>
          );
        })}
      </div>

      <Select<string>
        ariaLabel="Filter by root agent"
        value={rootAgentFilter ?? ''}
        options={agentOptions}
        onChange={(next) => setRootAgentFilter(next === '' ? null : next)}
      />

      <Select<number>
        ariaLabel="Minimum trace duration"
        value={minLatencyMs}
        options={latencyOptions}
        onChange={setMinLatencyMs}
        mono
      />

      <Button
        variant="primary"
        size="sm"
        leadingIcon={<FlaskConical className="size-3.5" aria-hidden="true" />}
        onClick={handleSimulate}
        disabled={isSimulating}
        className="ml-auto"
      >
        {isSimulating ? 'Simulating…' : 'Simulate failover trace'}
      </Button>
    </div>
  );
}
