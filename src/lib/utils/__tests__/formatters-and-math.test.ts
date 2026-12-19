import { describe, expect, it } from 'vitest';

import {
  formatCompactNumber,
  formatCurrency,
  formatLatency,
  formatRelativeTime,
} from '@/lib/utils/formatters';
import { calculateMovingAverage, calculatePercentile, clamp } from '@/lib/utils/math';

describe('formatCurrency', () => {
  it('keeps four-decimal precision for sub-cent micro-costs', () => {
    expect(formatCurrency(0.0042)).toBe('$0.0042');
    expect(formatCurrency(0.001)).toBe('$0.0010');
  });

  it('rounds standard amounts to cents with thousands separators', () => {
    expect(formatCurrency(1240.5)).toBe('$1,240.50');
    expect(formatCurrency(0.01)).toBe('$0.01');
    expect(formatCurrency(99999.999)).toBe('$100,000.00');
  });

  it('handles zero, negative values and non-finite guards', () => {
    expect(formatCurrency(0)).toBe('$0.00');
    expect(formatCurrency(Number.NaN)).toBe('$0.00');
    expect(formatCurrency(Number.POSITIVE_INFINITY)).toBe('$0.00');
    expect(formatCurrency(-0.0042)).toBe('-$0.0042');
    expect(formatCurrency(-12.5)).toBe('-$12.50');
  });
});

describe('formatCompactNumber', () => {
  it('leaves sub-thousand values as rounded integers', () => {
    expect(formatCompactNumber(742)).toBe('742');
    expect(formatCompactNumber(999)).toBe('999');
  });

  it('applies K, M, B and T suffixes with trimmed trailing zeros', () => {
    expect(formatCompactNumber(1000)).toBe('1K');
    expect(formatCompactNumber(84_500)).toBe('84.5K');
    expect(formatCompactNumber(1_420_000)).toBe('1.42M');
    expect(formatCompactNumber(1_250_000_000)).toBe('1.25B');
    expect(formatCompactNumber(2_500_000_000_000)).toBe('2.5T');
    expect(formatCompactNumber(123_456)).toBe('123K');
  });

  it('keeps sign for negatives and guards non-finite input', () => {
    expect(formatCompactNumber(-1_500)).toBe('-1.5K');
    expect(formatCompactNumber(Number.NaN)).toBe('0');
    expect(formatCompactNumber(Number.NEGATIVE_INFINITY)).toBe('0');
  });
});

describe('formatLatency', () => {
  it('formats sub-second latencies in milliseconds', () => {
    expect(formatLatency(0)).toBe('0ms');
    expect(formatLatency(342)).toBe('342ms');
    expect(formatLatency(999)).toBe('999ms');
    expect(formatLatency(999.4)).toBe('999ms');
  });

  it('switches to seconds at one second and above', () => {
    expect(formatLatency(1000)).toBe('1s');
    expect(formatLatency(1500)).toBe('1.5s');
    expect(formatLatency(1840)).toBe('1.84s');
    expect(formatLatency(12_000)).toBe('12s');
    expect(formatLatency(120_000)).toBe('120s');
  });

  it('guards negative and non-finite input', () => {
    expect(formatLatency(-5)).toBe('0ms');
    expect(formatLatency(Number.NaN)).toBe('0ms');
  });
});

describe('formatRelativeTime', () => {
  const now = 1_700_000_000_000;

  it('buckets elapsed time into seconds, minutes, hours and days', () => {
    expect(formatRelativeTime(now - 300, now)).toBe('just now');
    expect(formatRelativeTime(now - 12_000, now)).toBe('12s ago');
    expect(formatRelativeTime(now - 4 * 60_000, now)).toBe('4m ago');
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe('3h ago');
    expect(formatRelativeTime(now - 2 * 86_400_000, now)).toBe('2d ago');
  });

  it('clamps future timestamps and guards invalid input', () => {
    expect(formatRelativeTime(now + 60_000, now)).toBe('just now');
    expect(formatRelativeTime(Number.NaN, now)).toBe('—');
  });
});

describe('clamp', () => {
  it('bounds values into the inclusive range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
    expect(clamp(10, 0, 10)).toBe(10);
  });

  it('returns the minimum for NaN', () => {
    expect(clamp(Number.NaN, 3, 10)).toBe(3);
  });
});

describe('calculatePercentile', () => {
  it('returns zero for an empty sample set', () => {
    expect(calculatePercentile([], 95)).toBe(0);
  });

  it('returns the single sample regardless of percentile', () => {
    expect(calculatePercentile([42], 50)).toBe(42);
    expect(calculatePercentile([42], 99)).toBe(42);
  });

  it('interpolates P50, P95 and P99 on unsorted input', () => {
    const samples = [5, 1, 3, 2, 4];
    expect(calculatePercentile(samples, 50)).toBe(3);
    expect(calculatePercentile(samples, 95)).toBeCloseTo(4.8, 5);
    expect(calculatePercentile(samples, 99)).toBeCloseTo(4.96, 5);
    expect(calculatePercentile(samples, 0)).toBe(1);
    expect(calculatePercentile(samples, 100)).toBe(5);
  });

  it('ignores non-finite samples and clamps out-of-range percentiles', () => {
    expect(calculatePercentile([1, Number.NaN, 3, Number.POSITIVE_INFINITY], 50)).toBe(2);
    expect(calculatePercentile([1, 2, 3], 150)).toBe(3);
    expect(calculatePercentile([1, 2, 3], -20)).toBe(1);
  });
});

describe('calculateMovingAverage', () => {
  it('returns an empty array for an empty input', () => {
    expect(calculateMovingAverage([], 3)).toEqual([]);
  });

  it('averages trailing windows with partial windows at the start', () => {
    expect(calculateMovingAverage([1, 2, 3, 4, 5], 3)).toEqual([1, 1.5, 2, 3, 4]);
    expect(calculateMovingAverage([2, 4], 5)).toEqual([2, 3]);
  });

  it('returns the raw series for a window of one', () => {
    expect(calculateMovingAverage([4, 8, 12], 1)).toEqual([4, 8, 12]);
  });

  it('normalizes invalid window sizes to one', () => {
    expect(calculateMovingAverage([4, 8, 12], 0)).toEqual([4, 8, 12]);
    expect(calculateMovingAverage([4, 8, 12], -3)).toEqual([4, 8, 12]);
    expect(calculateMovingAverage([4, 8, 12], Number.NaN)).toEqual([4, 8, 12]);
    expect(calculateMovingAverage([4, 8, 12], Number.POSITIVE_INFINITY)).toEqual([4, 8, 12]);
  });

  it('treats non-finite samples as zero', () => {
    expect(calculateMovingAverage([1, Number.NaN, 3], 2)).toEqual([1, 0.5, 1.5]);
  });
});
