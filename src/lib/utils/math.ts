/**
 * Clamps `value` into the inclusive `[min, max]` range.
 */
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes a percentile using linear interpolation between closest ranks.
 *
 * @param values Raw samples; unsorted input is fine.
 * @param percentile Target percentile as `0..100` (e.g. `95` for P95).
 * @returns The interpolated percentile, or `0` for an empty sample set.
 */
export function calculatePercentile(
  values: readonly number[],
  percentile: number,
): number {
  const samples = values.filter((value) => Number.isFinite(value));
  if (samples.length === 0) {
    return 0;
  }

  const sorted = [...samples].sort((left, right) => left - right);
  if (sorted.length === 1) {
    return sorted[0] ?? 0;
  }

  const boundedPercentile = clamp(percentile, 0, 100);
  const rank = (boundedPercentile / 100) * (sorted.length - 1);
  const lowerIndex = Math.floor(rank);
  const upperIndex = Math.ceil(rank);
  const lowerValue = sorted[lowerIndex] ?? 0;
  const upperValue = sorted[upperIndex] ?? lowerValue;
  const fraction = rank - lowerIndex;

  return lowerValue + (upperValue - lowerValue) * fraction;
}

/**
 * Computes a trailing moving average.
 *
 * The first `windowSize - 1` entries average only the samples available so far,
 * so the output always has the same length as the input.
 *
 * @param values Raw series.
 * @param windowSize Number of samples per window (must be `>= 1`).
 * @returns A new array of moving averages; empty when the input is empty.
 */
export function calculateMovingAverage(
  values: readonly number[],
  windowSize: number,
): readonly number[] {
  if (values.length === 0) {
    return [];
  }

  const effectiveWindow = Number.isFinite(windowSize)
    ? Math.max(1, Math.floor(windowSize))
    : 1;
  const sanitize = (sample: number | undefined): number =>
    sample !== undefined && Number.isFinite(sample) ? sample : 0;
  const result: number[] = [];
  let runningSum = 0;

  for (let index = 0; index < values.length; index += 1) {
    const current = sanitize(values[index]);
    runningSum += current;

    if (index >= effectiveWindow) {
      runningSum -= sanitize(values[index - effectiveWindow]);
    }

    const sampleCount = Math.min(index + 1, effectiveWindow);
    result.push(runningSum / sampleCount);
  }

  return result;
}
