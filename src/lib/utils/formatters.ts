const SUB_CENT_THRESHOLD = 0.01;

const standardCurrencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const subCentCurrencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

const integerFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});

const trimTrailingZeros = (text: string): string =>
  text.includes('.') ? text.replace(/\.?0+$/, '') : text;

/**
 * Formats a USD amount, preserving sub-cent precision for micro-costs.
 *
 * `0.0042` -> `"$0.0042"`, `1240.5` -> `"$1,240.50"`, `0` -> `"$0.00"`.
 */
export function formatCurrency(valueUsd: number): string {
  if (!Number.isFinite(valueUsd)) {
    return '$0.00';
  }

  const absolute = Math.abs(valueUsd);
  if (absolute === 0) {
    return '$0.00';
  }

  return absolute < SUB_CENT_THRESHOLD
    ? subCentCurrencyFormatter.format(valueUsd)
    : standardCurrencyFormatter.format(valueUsd);
}

const COMPACT_UNITS = [
  { threshold: 1_000_000_000_000, suffix: 'T' },
  { threshold: 1_000_000_000, suffix: 'B' },
  { threshold: 1_000_000, suffix: 'M' },
  { threshold: 1_000, suffix: 'K' },
] as const;

/**
 * Formats large counters with up to two decimals and a magnitude suffix.
 *
 * `1_420_000` -> `"1.42M"`, `84_500` -> `"84.5K"`, `742` -> `"742"`.
 */
export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }

  const absolute = Math.abs(value);
  const sign = value < 0 ? '-' : '';

  for (const { threshold, suffix } of COMPACT_UNITS) {
    if (absolute >= threshold) {
      const scaled = absolute / threshold;
      const fixed = scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(2);
      return `${sign}${trimTrailingZeros(fixed)}${suffix}`;
    }
  }

  return `${sign}${integerFormatter.format(Math.round(absolute))}`;
}

/**
 * Formats a latency in milliseconds, switching to seconds above 1s.
 *
 * `342` -> `"342ms"`, `1840` -> `"1.84s"`.
 */
export function formatLatency(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    return '0ms';
  }

  if (milliseconds < 1_000) {
    return `${integerFormatter.format(Math.round(milliseconds))}ms`;
  }

  const seconds = milliseconds / 1_000;
  const fixed = seconds >= 100 ? seconds.toFixed(0) : seconds.toFixed(2);
  return `${trimTrailingZeros(fixed)}s`;
}

const RELATIVE_BUCKETS = [
  { unit: 'd', ms: 86_400_000 },
  { unit: 'h', ms: 3_600_000 },
  { unit: 'm', ms: 60_000 },
  { unit: 's', ms: 1_000 },
] as const;

/**
 * Formats the elapsed time between `timestamp` and `now` as a short relative label.
 *
 * `12s ago`, `4m ago`, `3h ago`, `2d ago`.
 */
export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  if (!Number.isFinite(timestamp)) {
    return '—';
  }

  const reference = Number.isFinite(now) ? now : Date.now();
  const elapsedMs = Math.max(0, reference - timestamp);

  for (const { unit, ms } of RELATIVE_BUCKETS) {
    if (elapsedMs >= ms) {
      return `${Math.floor(elapsedMs / ms)}${unit} ago`;
    }
  }

  return 'just now';
}
