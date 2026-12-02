import type { ApiKeyId, HealthStatus, ModelId, ProviderId } from './common';
import type { TokenBurnPoint } from './telemetry';

/** Supported upstream LLM vendors shown in the fleet grid. */
export type ProviderVendor = 'deepseek' | 'openai' | 'anthropic' | 'google' | 'groq';

/** Static capabilities and pricing for a model available on a provider. */
export interface LLMModelSpec {
  readonly id: ModelId;
  readonly providerId: ProviderId;
  readonly vendor: ProviderVendor;
  /** Human readable name, e.g. "DeepSeek V4.1 Flash", "GPT-4o". */
  readonly displayName: string;
  /** USD per 1M prompt tokens. */
  readonly inputCostPerMillion: number;
  /** USD per 1M completion tokens. */
  readonly outputCostPerMillion: number;
  readonly maxContextTokens: number;
  readonly defaultRpmLimit: number;
  readonly defaultTpmLimit: number;
}

/** A provisioned provider credential with live quota counters and budget caps. */
export interface ApiKeyCredential {
  readonly id: ApiKeyId;
  readonly providerId: ProviderId;
  /** Human readable key label, e.g. "prod-eu-west-primary". */
  readonly label: string;
  /** Redacted key preview, e.g. "sk-ds-...9f4a". */
  readonly maskedKey: string;
  readonly status: HealthStatus;
  readonly rpmCurrent: number;
  readonly rpmLimit: number;
  readonly tpmCurrent: number;
  readonly tpmLimit: number;
  readonly monthlySpendUsd: number;
  readonly monthlyBudgetCapUsd: number;
  /** Unix epoch milliseconds of the last successful request. */
  readonly lastUsedAt: number;
}

/** One cell of the 24-hour latency heatmap matrix. */
export interface LatencyHeatmapCell {
  readonly providerVendor: ProviderVendor;
  /** Hour of day, 0..23. */
  readonly hourBucket: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly requestVolume: number;
}

/** Re-exported so persistence code can import burn metrics from the fleet module. */
export type { TokenBurnPoint };
