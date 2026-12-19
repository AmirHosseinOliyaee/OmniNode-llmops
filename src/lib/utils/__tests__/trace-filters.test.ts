import { describe, expect, it } from 'vitest';

import {
  collectRootAgentNames,
  countTracesByStatus,
  filterTraces,
  TRACE_LATENCY_OPTIONS,
  TRACE_STATUS_TABS,
} from '@/lib/utils/trace-filters';
import type { TraceFilterCriteria } from '@/lib/utils/trace-filters';
import { toTraceId } from '@/types/common';
import type { AgentExecutionTrace, TraceOverallStatus } from '@/types/traces';

const makeTrace = (
  id: string,
  status: TraceOverallStatus,
  sessionName: string,
  rootAgentName: string,
  totalDurationMs: number,
): AgentExecutionTrace => ({
  id: toTraceId(id),
  sessionName,
  rootAgentName,
  startedAt: 1_700_000_000_000,
  totalDurationMs,
  totalTokens: 0,
  totalCostUsd: 0,
  overallStatus: status,
  fallbackCount: 0,
  spans: [],
});

const TRACES: readonly AgentExecutionTrace[] = [
  makeTrace('trace-pr-audit', 'SUCCESS', 'PR Security Auditor', 'SentinelAuditor', 4_200),
  makeTrace('trace-nl2sql', 'PARTIAL_RECOVERY', 'NL-to-SQL Warehouse Agent', 'QuerySmith', 5_300),
  makeTrace('trace-cost-hunter', 'FAILED', 'Infra Cost Anomaly Hunter', 'SpendSleuth', 5_200),
  makeTrace('trace-voice-probe', 'SUCCESS', 'Realtime Voice Agent Probe', 'EchoProbe', 900),
];

const BASE_CRITERIA: TraceFilterCriteria = {
  status: 'ALL',
  searchQuery: '',
  rootAgentName: null,
  minLatencyMs: 0,
};

describe('filterTraces', () => {
  it('returns every trace when no facets are active', () => {
    expect(filterTraces(TRACES, BASE_CRITERIA)).toHaveLength(TRACES.length);
  });

  it('filters by each status tab', () => {
    const success = filterTraces(TRACES, { ...BASE_CRITERIA, status: 'SUCCESS' });
    expect(success.map((trace) => trace.id)).toEqual(['trace-pr-audit', 'trace-voice-probe']);

    const recovery = filterTraces(TRACES, { ...BASE_CRITERIA, status: 'PARTIAL_RECOVERY' });
    expect(recovery.map((trace) => trace.id)).toEqual(['trace-nl2sql']);

    const failed = filterTraces(TRACES, { ...BASE_CRITERIA, status: 'FAILED' });
    expect(failed.map((trace) => trace.id)).toEqual(['trace-cost-hunter']);
  });

  it('matches search queries case-insensitively across session, agent and id', () => {
    const bySession = filterTraces(TRACES, {
      ...BASE_CRITERIA,
      searchQuery: '  warehouse  ',
    });
    expect(bySession.map((trace) => trace.id)).toEqual(['trace-nl2sql']);

    const byAgent = filterTraces(TRACES, { ...BASE_CRITERIA, searchQuery: 'echo' });
    expect(byAgent.map((trace) => trace.id)).toEqual(['trace-voice-probe']);

    const byId = filterTraces(TRACES, { ...BASE_CRITERIA, searchQuery: 'TRACE-PR-AUDIT' });
    expect(byId.map((trace) => trace.id)).toEqual(['trace-pr-audit']);
  });

  it('filters by root agent name with exact matching', () => {
    const exact = filterTraces(TRACES, { ...BASE_CRITERIA, rootAgentName: 'QuerySmith' });
    expect(exact.map((trace) => trace.id)).toEqual(['trace-nl2sql']);

    const partial = filterTraces(TRACES, { ...BASE_CRITERIA, rootAgentName: 'Query' });
    expect(partial).toHaveLength(0);
  });

  it('applies the minimum latency threshold inclusively', () => {
    const overTwoSeconds = filterTraces(TRACES, { ...BASE_CRITERIA, minLatencyMs: 2_000 });
    expect(overTwoSeconds.map((trace) => trace.id)).toEqual([
      'trace-pr-audit',
      'trace-nl2sql',
      'trace-cost-hunter',
    ]);

    const overFiveSeconds = filterTraces(TRACES, { ...BASE_CRITERIA, minLatencyMs: 5_000 });
    expect(overFiveSeconds.map((trace) => trace.id)).toEqual(['trace-nl2sql', 'trace-cost-hunter']);

    const exactBoundary = filterTraces(TRACES, { ...BASE_CRITERIA, minLatencyMs: 4_200 });
    expect(exactBoundary.map((trace) => trace.id)).toContain('trace-pr-audit');
  });

  it('intersects status, search, root agent and latency facets', () => {
    const combined = filterTraces(TRACES, {
      status: 'PARTIAL_RECOVERY',
      searchQuery: 'sql',
      rootAgentName: 'QuerySmith',
      minLatencyMs: 5_000,
    });
    expect(combined.map((trace) => trace.id)).toEqual(['trace-nl2sql']);

    const excluded = filterTraces(TRACES, {
      status: 'SUCCESS',
      searchQuery: 'sql',
      rootAgentName: null,
      minLatencyMs: 0,
    });
    expect(excluded).toHaveLength(0);
  });
});

describe('countTracesByStatus', () => {
  it('counts facets without letting the active status tab skew results', () => {
    const counts = countTracesByStatus(TRACES, {
      ...BASE_CRITERIA,
      status: 'FAILED',
      minLatencyMs: 5_000,
    });
    expect(counts).toEqual({
      ALL: 2,
      SUCCESS: 0,
      PARTIAL_RECOVERY: 1,
      FAILED: 1,
    });
  });

  it('honours search and agent facets in the tab counts', () => {
    const counts = countTracesByStatus(TRACES, {
      ...BASE_CRITERIA,
      searchQuery: 'agent',
      rootAgentName: 'EchoProbe',
    });
    expect(counts).toEqual({
      ALL: 1,
      SUCCESS: 1,
      PARTIAL_RECOVERY: 0,
      FAILED: 0,
    });
  });

  it('exposes facet option tables in display order', () => {
    expect(TRACE_STATUS_TABS.map((tab) => tab.value)).toEqual([
      'ALL',
      'SUCCESS',
      'PARTIAL_RECOVERY',
      'FAILED',
    ]);
    expect(TRACE_LATENCY_OPTIONS[0]?.value).toBe(0);
    expect(TRACE_LATENCY_OPTIONS.map((option) => option.value)).toEqual([
      0, 1_000, 2_500, 5_000,
    ]);
  });
});

describe('collectRootAgentNames', () => {
  it('returns distinct root agent names sorted alphabetically', () => {
    const withDuplicate = [...TRACES, makeTrace('trace-dup', 'SUCCESS', 'Dup', 'EchoProbe', 10)];
    expect(collectRootAgentNames(withDuplicate)).toEqual([
      'EchoProbe',
      'QuerySmith',
      'SentinelAuditor',
      'SpendSleuth',
    ]);
  });

  it('returns an empty list for no traces', () => {
    expect(collectRootAgentNames([])).toEqual([]);
  });
});
