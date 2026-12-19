'use client';

import { create } from 'zustand';

import { getDatabase } from '@/lib/db/dexie';
import { ensureSeededDatabase } from '@/lib/db/seed';
import type { SpanId, TraceId } from '@/types/common';
import type { AgentExecutionTrace, TraceOverallStatus } from '@/types/traces';

export type TraceStatusFilter = 'ALL' | TraceOverallStatus;

/** Maximum number of traces retained in memory once live traces stream in. */
const MAX_TRACES_IN_MEMORY = 60;

export interface TraceStoreState {
  readonly traces: readonly AgentExecutionTrace[];
  readonly activeTraceId: TraceId | null;
  readonly selectedSpanId: SpanId | null;
  readonly statusFilter: TraceStatusFilter;
  readonly searchQuery: string;
  /** Restricts the list to one root agent, or all agents when null. */
  readonly rootAgentFilter: string | null;
  /** Minimum total trace duration in milliseconds; 0 disables the filter. */
  readonly minLatencyMs: number;

  readonly loadTraces: () => Promise<void>;
  readonly selectTrace: (traceId: TraceId) => void;
  readonly selectSpan: (spanId: SpanId | null) => void;
  readonly setStatusFilter: (status: TraceStatusFilter) => void;
  readonly setSearchQuery: (query: string) => void;
  readonly setRootAgentFilter: (agentName: string | null) => void;
  readonly setMinLatencyMs: (minLatencyMs: number) => void;
  readonly injectSimulatedTrace: (trace: AgentExecutionTrace) => Promise<void>;
}

export const useTraceStore = create<TraceStoreState>()((set, get) => ({
  traces: [],
  activeTraceId: null,
  selectedSpanId: null,
  statusFilter: 'ALL',
  searchQuery: '',
  rootAgentFilter: null,
  minLatencyMs: 0,

  loadTraces: async () => {
    await ensureSeededDatabase();
    const storedTraces = await getDatabase().traces.orderBy('startedAt').reverse().toArray();
    const traces = storedTraces.slice(0, MAX_TRACES_IN_MEMORY);
    const currentActiveId = get().activeTraceId;
    const stillPresent =
      currentActiveId !== null && traces.some((trace) => trace.id === currentActiveId);

    set({
      traces,
      activeTraceId: stillPresent ? currentActiveId : (traces[0]?.id ?? null),
      selectedSpanId: null,
    });
  },

  selectTrace: (traceId) => {
    const isKnownTrace = get().traces.some((trace) => trace.id === traceId);
    if (!isKnownTrace) {
      return;
    }
    set({ activeTraceId: traceId, selectedSpanId: null });
  },

  selectSpan: (spanId) => {
    set({ selectedSpanId: spanId });
  },

  setStatusFilter: (status) => {
    set({ statusFilter: status });
  },

  setSearchQuery: (query) => {
    set({ searchQuery: query });
  },

  setRootAgentFilter: (agentName) => {
    set({ rootAgentFilter: agentName });
  },

  setMinLatencyMs: (minLatencyMs) => {
    set({ minLatencyMs });
  },

  injectSimulatedTrace: async (trace) => {
    await getDatabase().traces.put({ ...trace });

    const traces = [trace, ...get().traces.filter((existing) => existing.id !== trace.id)].slice(
      0,
      MAX_TRACES_IN_MEMORY,
    );

    set({ traces });
  },
}));
