import { describe, expect, it } from 'vitest';

import { createSimulatedFailoverTrace, generateInitialLatencyHeatmap } from '@/lib/db/seed';
import type { ProviderVendor } from '@/types/fleet';

const VENDORS: readonly ProviderVendor[] = [
  'deepseek',
  'openai',
  'anthropic',
  'google',
  'groq',
];

describe('generateInitialLatencyHeatmap', () => {
  const cells = generateInitialLatencyHeatmap();

  it('produces exactly 120 cells: 24 hours across 5 vendors', () => {
    expect(cells).toHaveLength(24 * 5);
    expect(new Set(cells.map((cell) => cell.providerVendor))).toEqual(new Set(VENDORS));
  });

  it('covers every hour bucket 0..23 exactly once per vendor', () => {
    for (const vendor of VENDORS) {
      const hours = cells
        .filter((cell) => cell.providerVendor === vendor)
        .map((cell) => cell.hourBucket)
        .sort((left, right) => left - right);
      expect(hours).toEqual(Array.from({ length: 24 }, (_, hour) => hour));
    }
  });

  it('keeps p50 <= p95 <= p99 and non-negative integer volume on every cell', () => {
    for (const cell of cells) {
      expect(cell.p50Ms).toBeGreaterThan(0);
      expect(cell.p50Ms).toBeLessThanOrEqual(cell.p95Ms);
      expect(cell.p95Ms).toBeLessThanOrEqual(cell.p99Ms);
      expect(cell.requestVolume).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(cell.requestVolume)).toBe(true);
    }
  });

  it('is deterministic across calls', () => {
    expect(generateInitialLatencyHeatmap()).toEqual(cells);
  });
});

describe('createSimulatedFailoverTrace', () => {
  const startedAt = 1_700_000_000_000;

  it('marks the trace as PARTIAL_RECOVERY with one fallback switch', () => {
    const trace = createSimulatedFailoverTrace(startedAt, 4);
    expect(trace.overallStatus).toBe('PARTIAL_RECOVERY');
    expect(trace.fallbackCount).toBe(1);
    expect(trace.spans.filter((span) => span.kind === 'FALLBACK_SWITCH')).toHaveLength(1);
  });

  it('builds valid parent-child span references and unique ids', () => {
    for (let sequence = 0; sequence < 6; sequence += 1) {
      const trace = createSimulatedFailoverTrace(startedAt, sequence);
      const spanIds = new Set(trace.spans.map((span) => span.id));
      expect(spanIds.size).toBe(trace.spans.length);

      const roots = trace.spans.filter((span) => span.parentSpanId === null);
      expect(roots).toHaveLength(1);

      for (const span of trace.spans) {
        expect(span.traceId).toBe(trace.id);
        if (span.parentSpanId !== null) {
          expect(spanIds.has(span.parentSpanId)).toBe(true);
          expect(span.parentSpanId).not.toBe(span.id);
        }
      }
    }
  });

  it('keeps non-negative durations and span timings inside the trace window', () => {
    for (let sequence = 0; sequence < 6; sequence += 1) {
      const trace = createSimulatedFailoverTrace(startedAt, sequence);
      expect(trace.totalDurationMs).toBeGreaterThan(0);
      expect(trace.totalTokens).toBeGreaterThan(0);
      expect(trace.totalCostUsd).toBeGreaterThanOrEqual(0);

      for (const span of trace.spans) {
        expect(span.durationMs).toBeGreaterThanOrEqual(0);
        expect(span.startTimeMs).toBeGreaterThanOrEqual(trace.startedAt);
        expect(Number.isFinite(span.costUsd)).toBe(true);
      }
    }
  });

  it('contains the error span, fallback span and recovered fallback generation', () => {
    const trace = createSimulatedFailoverTrace(startedAt, 2);
    const errorSpan = trace.spans.find((span) => span.outcome.status === 'ERROR');
    expect(errorSpan?.outcome.status).toBe('ERROR');
    if (errorSpan?.outcome.status === 'ERROR') {
      expect(errorSpan.outcome.errorCode).toBe('RATE_LIMIT_429');
    }

    const fallbackIndex = trace.spans.findIndex((span) => span.kind === 'FALLBACK_SWITCH');
    expect(fallbackIndex).toBeGreaterThan(-1);
    const fallbackSpan = trace.spans[fallbackIndex];
    expect(fallbackSpan?.metadata.toModel).toBe('deepseek-v4.1-flash');

    const recoveredSpan = trace.spans
      .slice(fallbackIndex + 1)
      .find((span) => span.kind === 'LLM_CALL' && span.metadata.recovered === true);
    expect(recoveredSpan).toBeDefined();
    expect(recoveredSpan?.outcome.status).toBe('SUCCESS');
    expect(recoveredSpan?.modelId).toBe('deepseek-v4.1-flash');
  });

  it('alternates error code and primary model by sequence parity', () => {
    const even = createSimulatedFailoverTrace(startedAt, 0);
    const odd = createSimulatedFailoverTrace(startedAt, 1);
    const evenError = even.spans.find((span) => span.outcome.status === 'ERROR');
    const oddError = odd.spans.find((span) => span.outcome.status === 'ERROR');
    expect(evenError?.outcome.status === 'ERROR' ? evenError.outcome.errorCode : null).toBe(
      'RATE_LIMIT_429',
    );
    expect(oddError?.outcome.status === 'ERROR' ? oddError.outcome.errorCode : null).toBe(
      'TIMEOUT_504',
    );
    expect(even.id).not.toBe(odd.id);
    expect(even.spans[0]?.modelId).toBe('gpt-4o');
    expect(odd.spans[0]?.modelId).toBe('gemini-2.5-pro');
  });
});
