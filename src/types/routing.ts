import type { ModelId, PolicyId } from './common';

/** Condition kinds that can trigger a failover to the next route node. */
export type TriggerConditionType =
  | 'HTTP_429'
  | 'HTTP_5XX'
  | 'LATENCY_EXCEEDS_MS'
  | 'BUDGET_EXCEEDED';

/** A single enabled trigger condition on a routing policy. */
export interface RoutingTriggerRule {
  readonly condition: TriggerConditionType;
  /** Threshold value, e.g. `1800` (ms) for `LATENCY_EXCEEDS_MS`. */
  readonly thresholdValue?: number;
}

/** Position of a model inside a fallback chain. */
export type FallbackRouteRole = 'PRIMARY' | 'SECONDARY_FALLBACK' | 'TERTIARY_EMERGENCY';

/** One node of the fallback DAG chain. */
export interface FallbackRouteNode {
  readonly id: string;
  readonly role: FallbackRouteRole;
  readonly modelId: ModelId;
  /** Share of traffic routed to this node, 0..100, for canary/split routing. */
  readonly weightPct: number;
  readonly maxRetries: number;
  readonly timeoutMs: number;
}

/** A named, ordered fallback chain with its trigger rules. */
export interface FallbackRoutingPolicy {
  readonly id: PolicyId;
  /** e.g. "High-Throughput Production Pipeline". */
  readonly name: string;
  readonly isActive: boolean;
  readonly nodes: readonly FallbackRouteNode[];
  readonly triggers: readonly RoutingTriggerRule[];
  /** Unix epoch milliseconds of the last edit. */
  readonly updatedAt: number;
}
