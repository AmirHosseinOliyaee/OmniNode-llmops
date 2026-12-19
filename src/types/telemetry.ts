import type { ModelId } from './common';
import type { ProviderVendor } from './fleet';

/** A single simulation tick of token burn, cost and latency for one model. */
export interface TokenBurnPoint {
  /** Unix epoch milliseconds of the tick. */
  readonly timestamp: number;
  readonly providerVendor: ProviderVendor;
  readonly modelId: ModelId;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly costUsd: number;
  readonly p95LatencyMs: number;
  readonly errorCount: number;
  readonly failoverTriggered: boolean;
}

/** Aggregate KPI values rendered by the cost velocity cards and topbar ticker. */
export interface TelemetryKpiSummary {
  /** Total prompt + completion tokens observed in the active window. */
  readonly totalTokens: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  /** Total spend across all providers in the active window. */
  readonly totalCostUsd: number;
  /** Tokens per second over the active window. */
  readonly tokensPerSecond: number;
  /** Spend velocity in USD per hour. */
  readonly costVelocityUsdPerHour: number;
  /** Linear projection of the current burn rate to a 30-day month. */
  readonly projectedMonthlyCostUsd: number;
  /** Sum of current request-per-minute counters across active keys. */
  readonly activeRpmTotal: number;
  /** Sum of current tokens-per-minute counters across active keys. */
  readonly activeTpmTotal: number;
  /** P50 request latency for the active window, in milliseconds. */
  readonly p50LatencyMs: number;
  /** P95 request latency for the active window, in milliseconds. */
  readonly p95LatencyMs: number;
  /** P99 request latency for the active window, in milliseconds. */
  readonly p99LatencyMs: number;
  /** Share of failed requests in the active window, 0..1. */
  readonly errorRate: number;
  /** Number of automatic provider failovers in the active window. */
  readonly failoverCount: number;
  /** Estimated USD saved by routing to cheaper fallbacks instead of primary. */
  readonly failoverSavingsUsd: number;
}
