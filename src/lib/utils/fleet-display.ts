import type { HealthStatus } from '@/types/common';
import type { ProviderVendor } from '@/types/fleet';

/** Display order used by every fleet surface (table pills, heatmap rows). */
export const VENDOR_ORDER: readonly ProviderVendor[] = [
  'deepseek',
  'openai',
  'anthropic',
  'google',
  'groq',
];

/** Human readable vendor names; never render the raw lowercase slug. */
export const VENDOR_LABEL: Readonly<Record<ProviderVendor, string>> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  groq: 'Groq',
};

/** Title case labels for the four health states. */
export const HEALTH_STATUS_LABEL: Readonly<Record<HealthStatus, string>> = {
  NOMINAL: 'Nominal',
  DEGRADED: 'Degraded',
  THROTTLED: 'Throttled',
  CIRCUIT_OPEN: 'Circuit open',
};

/** Health states in severity order, used by the status filter select. */
export const HEALTH_STATUS_ORDER: readonly HealthStatus[] = [
  'NOMINAL',
  'DEGRADED',
  'THROTTLED',
  'CIRCUIT_OPEN',
];

/**
 * Saturation percentage of `current` against `limit`, clamped to `0..100`.
 * Returns `0` for a non-positive limit so quota bars never divide by zero.
 */
export function utilizationPct(current: number, limit: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(limit) || limit <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, (current / limit) * 100));
}

/** Shared thermal bar tone: nominal under 70%, degraded under 90%, critical above. */
export function utilizationTone(percent: number): string {
  if (percent >= 90) {
    return 'bg-status-critical-bar';
  }
  if (percent >= 70) {
    return 'bg-status-degraded-bar';
  }
  return 'bg-status-nominal-bar';
}

/** Ink tone matching {@link utilizationTone}. */
export function utilizationInkTone(percent: number): string {
  if (percent >= 90) {
    return 'text-status-critical';
  }
  if (percent >= 70) {
    return 'text-status-degraded';
  }
  return 'text-ink-secondary';
}
