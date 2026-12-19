'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils/cn';
import { calculatePercentile } from '@/lib/utils/math';
import { formatCompactNumber, formatLatency } from '@/lib/utils/formatters';
import { VENDOR_LABEL, VENDOR_ORDER } from '@/lib/utils/fleet-display';
import { useFleetStore } from '@/store/use-fleet-store';
import type { LatencyHeatmapCell, ProviderVendor } from '@/types/fleet';

type LatencyMetric = 'P50' | 'P95' | 'P99';

const METRICS: readonly LatencyMetric[] = ['P50', 'P95', 'P99'];

const METRIC_FIELD: Readonly<
  Record<LatencyMetric, 'p50Ms' | 'p95Ms' | 'p99Ms'>
> = {
  P50: 'p50Ms',
  P95: 'p95Ms',
  P99: 'p99Ms',
};

/** Upper bounds of tiers 0–3 for each percentile; tier 4 is everything above. */
const TIER_CEILINGS: Readonly<Record<LatencyMetric, readonly [number, number, number, number]>> =
  {
    P50: [200, 350, 500, 700],
    P95: [300, 600, 900, 1_200],
    P99: [450, 800, 1_200, 1_600],
  };

const TIER_CLASS: readonly string[] = [
  'bg-status-nominal-bar/20',
  'bg-status-nominal-bar/45',
  'bg-status-degraded-bar/40',
  'bg-status-degraded-bar/65',
  'bg-status-critical-bar/70',
];

const HOURS: readonly number[] = Array.from({ length: 24 }, (_, hour) => hour);

const tierForLatency = (milliseconds: number, metric: LatencyMetric): number => {
  const ceilings = TIER_CEILINGS[metric];
  if (milliseconds < ceilings[0]) {
    return 0;
  }
  if (milliseconds < ceilings[1]) {
    return 1;
  }
  if (milliseconds < ceilings[2]) {
    return 2;
  }
  if (milliseconds < ceilings[3]) {
    return 3;
  }
  return 4;
};

const legendLabels = (metric: LatencyMetric): readonly string[] => {
  const ceilings = TIER_CEILINGS[metric];
  return [
    `<${formatLatency(ceilings[0])}`,
    `${formatLatency(ceilings[0])}–${formatLatency(ceilings[1])}`,
    `${formatLatency(ceilings[1])}–${formatLatency(ceilings[2])}`,
    `${formatLatency(ceilings[2])}–${formatLatency(ceilings[3])}`,
    `≥${formatLatency(ceilings[3])}`,
  ];
};

interface ActiveCell {
  readonly vendor: ProviderVendor;
  readonly hourBucket: number;
}

/**
 * 24-hour by vendor latency matrix.
 *
 * Read-only over the store: cells are tinted with the desaturated editorial
 * scale, hovering or focusing one writes the exact percentiles into a fixed
 * readout strip so nothing shifts vertically.
 */
export function LatencyHeatmap() {
  const latencyHeatmap = useFleetStore((state) => state.latencyHeatmap);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);
  const [metric, setMetric] = useState<LatencyMetric>('P95');
  const [activeCell, setActiveCell] = useState<ActiveCell | null>(null);

  const cellIndex = useMemo<ReadonlyMap<string, LatencyHeatmapCell>>(() => {
    const index = new Map<string, LatencyHeatmapCell>();
    latencyHeatmap.forEach((cell) => {
      index.set(`${cell.providerVendor}:${cell.hourBucket}`, cell);
    });
    return index;
  }, [latencyHeatmap]);

  const metricField = METRIC_FIELD[metric];

  const vendorMedians = useMemo<
    readonly { readonly vendor: ProviderVendor; readonly p95Ms: number }[]
  >(
    () =>
      VENDOR_ORDER.flatMap((vendor) => {
        const samples = latencyHeatmap
          .filter((cell) => cell.providerVendor === vendor)
          .map((cell) => cell.p95Ms);
        return samples.length === 0
          ? []
          : [{ vendor, p95Ms: calculatePercentile(samples, 50) }];
      }),
    [latencyHeatmap],
  );

  const bestVendor = useMemo(() => {
    return vendorMedians.reduce<{ vendor: ProviderVendor; p95Ms: number } | null>(
      (best, current) => (best === null || current.p95Ms < best.p95Ms ? current : best),
      null,
    );
  }, [vendorMedians]);

  const overallMedian = useMemo(
    () => calculatePercentile(latencyHeatmap.map((cell) => cell[metricField]), 50),
    [latencyHeatmap, metricField],
  );

  const activeCellData =
    activeCell === null ? null : (cellIndex.get(`${activeCell.vendor}:${activeCell.hourBucket}`) ?? null);

  const legend = legendLabels(metric);

  return (
    <Card>
      <CardHeader
        actions={
          <div
            role="group"
            aria-label="Latency percentile"
            className="flex items-center gap-0.5 rounded-md border border-hairline bg-surface-subtle p-0.5"
          >
            {METRICS.map((option) => {
              const isActive = metric === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => setMetric(option)}
                  aria-pressed={isActive}
                  className={cn(
                    'inline-flex h-7 items-center rounded-[4px] px-2 font-mono text-xs font-medium tabular-nums transition-colors duration-100',
                    isActive
                      ? 'border border-hairline bg-surface text-ink shadow-[0_1px_2px_rgba(16,18,22,0.04)] dark:shadow-none'
                      : 'border border-transparent text-ink-muted hover:text-ink',
                  )}
                >
                  {option}
                </button>
              );
            })}
          </div>
        }
      >
        <CardTitle>24-Hour Provider Latency Matrix</CardTitle>
        <p className="mt-0.5 text-xs text-ink-muted">
          Hourly {metric} response latency per vendor · 00:00–23:59 local
        </p>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
          <span>
            best P95 vendor{' '}
            {bestVendor === null ? (
              <span className="font-mono tabular-nums">—</span>
            ) : (
              <>
                <span className="text-ink-secondary">{VENDOR_LABEL[bestVendor.vendor]}</span>{' '}
                <span className="font-mono tabular-nums text-ink-secondary">
                  {formatLatency(bestVendor.p95Ms)}
                </span>
              </>
            )}
          </span>
          <span className="h-3 w-px bg-hairline" aria-hidden="true" />
          <span>
            fleet median {metric}{' '}
            <span className="font-mono tabular-nums text-ink-secondary">
              {formatLatency(overallMedian)}
            </span>
          </span>
          <span className="h-3 w-px bg-hairline" aria-hidden="true" />
          <span>
            {chaosOutageVendors.size === 0
              ? 'no injected outages'
              : `${chaosOutageVendors.size} vendor${chaosOutageVendors.size === 1 ? '' : 's'} in outage`}
          </span>
        </div>

        <div className="flex min-h-[34px] flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-hairline bg-surface-subtle/50 px-2.5 py-1.5">
          {activeCellData === null ? (
            <span className="text-xs text-ink-muted">
              Hover or focus a cell to inspect exact percentiles and request volume.
            </span>
          ) : (
            <>
              <span className="text-xs font-medium text-ink">
                {VENDOR_LABEL[activeCellData.providerVendor]}
              </span>
              <span className="font-mono text-xs tabular-nums text-ink-secondary">
                {String(activeCellData.hourBucket).padStart(2, '0')}:00–
                {String(activeCellData.hourBucket).padStart(2, '0')}:59
              </span>
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                P50{' '}
                <span className="text-ink-secondary">{formatLatency(activeCellData.p50Ms)}</span>
              </span>
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                P95{' '}
                <span className="text-ink-secondary">{formatLatency(activeCellData.p95Ms)}</span>
              </span>
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                P99{' '}
                <span className="text-ink-secondary">{formatLatency(activeCellData.p99Ms)}</span>
              </span>
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                vol{' '}
                <span className="text-ink-secondary">
                  {formatCompactNumber(activeCellData.requestVolume)}
                </span>
              </span>
            </>
          )}
        </div>

        {latencyHeatmap.length === 0 ? (
          <p className="py-10 text-center text-xs text-ink-muted">
            Awaiting the 24-hour latency matrix from IndexedDB.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-separate border-spacing-[2px]">
              <thead>
                <tr>
                  <th scope="col" className="w-[110px] pb-0.5 text-left" aria-label="Vendor" />
                  {HOURS.map((hour) => (
                    <th
                      key={hour}
                      scope="col"
                      className="pb-0.5 text-center font-mono text-xs font-normal tabular-nums text-ink-muted"
                    >
                      {String(hour).padStart(2, '0')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {VENDOR_ORDER.map((vendor) => {
                  const isOutage = chaosOutageVendors.has(vendor);
                  return (
                    <tr key={vendor}>
                      <th scope="row" className="py-0.5 pr-1.5 text-left align-middle">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              'size-[5px] shrink-0 rounded-full',
                              isOutage ? 'bg-status-critical-bar' : 'bg-status-nominal-bar',
                            )}
                            aria-hidden="true"
                          />
                          <span className="truncate text-xs text-ink">
                            {VENDOR_LABEL[vendor]}
                          </span>
                          {isOutage ? (
                            <AlertTriangle
                              className="size-3 shrink-0 text-status-critical"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>
                        {isOutage ? (
                          <span className="ml-[11px] text-xs uppercase tracking-[0.06em] text-status-critical">
                            outage
                          </span>
                        ) : null}
                      </th>

                      {HOURS.map((hour) => {
                        const cell = cellIndex.get(`${vendor}:${hour}`);
                        if (cell === undefined) {
                          return <td key={hour} className="p-0" />;
                        }
                        const value = cell[metricField];
                        const tier = tierForLatency(value, metric);
                        const isActive =
                          activeCell?.vendor === vendor && activeCell.hourBucket === hour;

                        return (
                          <td key={hour} className="p-0">
                            <button
                              type="button"
                              onMouseEnter={() => setActiveCell({ vendor, hourBucket: hour })}
                              onFocus={() => setActiveCell({ vendor, hourBucket: hour })}
                              onMouseLeave={() => setActiveCell(null)}
                              onBlur={() => setActiveCell(null)}
                              aria-label={`${VENDOR_LABEL[vendor]} ${String(hour).padStart(2, '0')}:00, ${metric} ${formatLatency(value)}, volume ${formatCompactNumber(cell.requestVolume)}`}
                              className={cn(
                                'block h-6 w-full rounded-[2px] transition-shadow duration-100 hover:ring-1 hover:ring-ink/25 hover:ring-inset focus-visible:ring-1 focus-visible:ring-ink/40 focus-visible:ring-inset',
                                TIER_CLASS[tier],
                                isActive && 'ring-1 ring-ink/50 ring-inset',
                              )}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-hairline pt-2.5">
          <span className="text-xs uppercase tracking-[0.08em] text-ink-muted">latency</span>
          {legend.map((label, index) => (
            <span key={label} className="flex items-center gap-1">
              <span
                className={cn('h-2.5 w-5 rounded-[2px]', TIER_CLASS[index])}
                aria-hidden="true"
              />
              <span className="font-mono text-xs tabular-nums text-ink-muted">{label}</span>
            </span>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
