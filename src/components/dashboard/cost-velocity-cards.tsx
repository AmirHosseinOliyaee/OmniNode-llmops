'use client';

import { ArrowDownRight, ArrowUpRight, Zap } from 'lucide-react';
import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { calculatePercentile } from '@/lib/utils/math';
import {
  formatCompactNumber,
  formatCurrency,
  formatLatency,
  formatRelativeTime,
} from '@/lib/utils/formatters';
import { cn } from '@/lib/utils/cn';
import { useFleetStore } from '@/store/use-fleet-store';
import { useRoutingStore } from '@/store/use-routing-store';
import { useTelemetryStore } from '@/store/use-telemetry-store';
import type { TimeWindow } from '@/types/common';
import type { TokenBurnPoint } from '@/types/telemetry';

const WINDOW_DURATION_MS: Readonly<Record<TimeWindow, number>> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '24h': 86_400_000,
};

/** Filters a burn series down to the trailing window anchored on its newest sample. */
const windowedPoints = (
  series: readonly TokenBurnPoint[],
  window: TimeWindow,
): readonly TokenBurnPoint[] => {
  const lastPoint = series[series.length - 1];
  if (lastPoint === undefined) {
    return [];
  }
  const cutoff = lastPoint.timestamp - WINDOW_DURATION_MS[window];
  return series.filter((point) => point.timestamp >= cutoff);
};

interface SparklineProps {
  readonly values: readonly number[];
}

/** Inline SVG sparkline; coordinates are derived from the samples at render time. */
function Sparkline({ values }: SparklineProps) {
  if (values.length < 2 || values.some((value) => !Number.isFinite(value))) {
    return <span className="text-xs text-ink-muted">no samples</span>;
  }

  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min === 0 ? 1 : max - min;
  const step = 100 / (values.length - 1);
  const points = values
    .map((value, index) => {
      const x = index * step;
      const y = 24 - ((value - min) / span) * 20;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox="0 0 100 26"
      preserveAspectRatio="none"
      className="h-6 w-20 text-accent"
      role="img"
      aria-label="Recent token velocity trend"
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

const percentInkTone = (percent: number): string => {
  if (percent >= 85) {
    return 'text-status-critical';
  }
  if (percent >= 70) {
    return 'text-status-degraded';
  }
  return 'text-status-nominal';
};

const percentBarTone = (percent: number): string => {
  if (percent >= 85) {
    return 'bg-status-critical-bar';
  }
  if (percent >= 70) {
    return 'bg-status-degraded-bar';
  }
  return 'bg-status-nominal-bar';
};

interface MetricCellProps {
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
  readonly subtitle: string;
  readonly footer: ReactNode;
}

/** Editorial metric cell: muted label, large mono figure, hairline footer. */
function MetricCell({ label, value, unit, subtitle, footer }: MetricCellProps) {
  return (
    <div className="flex min-w-0 flex-col bg-surface p-4">
      <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
        {label}
      </p>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="font-mono text-2xl font-semibold leading-none tabular-nums tracking-[-0.02em] text-ink">
          {value}
        </span>
        {unit !== undefined ? (
          <span className="font-mono text-xs uppercase tracking-[0.08em] text-ink-muted">
            {unit}
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 truncate text-xs tabular-nums text-ink-secondary">{subtitle}</p>
      <div className="mt-3.5 flex min-h-[22px] items-center justify-between gap-2 border-t border-hairline pt-2.5">
        {footer}
      </div>
    </div>
  );
}

/**
 * Four executive KPI cells in a single hairline-ruled band: token velocity,
 * projected spend, P95 fleet latency and failover protection/savings.
 */
export function CostVelocityCards() {
  const burnSeries = useTelemetryStore((state) => state.burnSeries);
  const activeRpmTotal = useTelemetryStore((state) => state.activeRpmTotal);
  const activeTpmTotal = useTelemetryStore((state) => state.activeTpmTotal);
  const projectedMonthlyCostUsd = useTelemetryStore((state) => state.projectedMonthlyCostUsd);
  const selectedWindow = useTelemetryStore((state) => state.selectedWindow);
  const apiKeys = useFleetStore((state) => state.apiKeys);
  const models = useFleetStore((state) => state.models);
  const policies = useRoutingStore((state) => state.policies);
  const selectedPolicyId = useRoutingStore((state) => state.selectedPolicyId);
  const lastFailoverEvent = useRoutingStore((state) => state.lastFailoverEvent);

  const points = windowedPoints(burnSeries, selectedWindow);
  const recentPoints = points.slice(-8);

  const tokenSamples = recentPoints.map((point) => point.promptTokens + point.completionTokens);
  const splitIndex = Math.max(1, Math.floor(tokenSamples.length / 2));
  const earlierTotal = tokenSamples.slice(0, splitIndex).reduce((sum, value) => sum + value, 0);
  const laterTotal = tokenSamples
    .slice(splitIndex)
    .reduce((sum, value) => sum + value, 0);
  const velocityDeltaPct =
    earlierTotal === 0 ? 0 : ((laterTotal - earlierTotal) / earlierTotal) * 100;

  const totalCostUsd = points.reduce((sum, point) => sum + point.costUsd, 0);
  const elapsedMinutes = Math.max(points.length - 1, 1);
  const burnPerMinuteUsd = totalCostUsd / elapsedMinutes;

  const monthlySpend = apiKeys.reduce((sum, key) => sum + key.monthlySpendUsd, 0);
  const monthlyBudget = apiKeys.reduce((sum, key) => sum + key.monthlyBudgetCapUsd, 0);
  const budgetUtilizationPct =
    monthlyBudget === 0 ? 0 : Math.min(100, (monthlySpend / monthlyBudget) * 100);

  const p95FleetLatencyMs = calculatePercentile(
    points.map((point) => point.p95LatencyMs),
    95,
  );
  const nominalKeys = apiKeys.filter((key) => key.status === 'NOMINAL').length;
  const degradedKeys = apiKeys.filter(
    (key) => key.status === 'DEGRADED' || key.status === 'THROTTLED',
  ).length;
  const downKeys = apiKeys.filter((key) => key.status === 'CIRCUIT_OPEN').length;

  const failoverPoints = points.filter((point) => point.failoverTriggered);
  const failoverCount = failoverPoints.length;

  const activePolicy =
    policies.find((policy) => policy.id === selectedPolicyId) ??
    policies.find((policy) => policy.isActive) ??
    null;
  const primaryNode = activePolicy?.nodes.find((node) => node.role === 'PRIMARY');
  const primaryModel =
    primaryNode === undefined
      ? undefined
      : models.find((model) => model.id === primaryNode.modelId);

  const failoverSavingsUsd =
    primaryModel === undefined
      ? 0
      : failoverPoints.reduce((sum, point) => {
          const withoutFailover =
            (point.promptTokens / 1_000_000) * primaryModel.inputCostPerMillion +
            (point.completionTokens / 1_000_000) * primaryModel.outputCostPerMillion;
          return sum + Math.max(0, withoutFailover - point.costUsd);
        }, 0);

  const displayNameFor = (modelId: string): string =>
    models.find((model) => model.id === modelId)?.displayName ?? modelId;

  const latencyVariant =
    p95FleetLatencyMs >= 1_800
      ? 'circuit_open'
      : p95FleetLatencyMs >= 1_200
        ? 'degraded'
        : 'nominal';

  return (
    <section
      aria-label="Fleet KPIs"
      className="grid gap-px overflow-hidden rounded-lg border border-hairline bg-hairline sm:grid-cols-2 xl:grid-cols-4"
    >
      <MetricCell
        label="Active token velocity"
        value={formatCompactNumber(activeTpmTotal)}
        unit="TPM"
        subtitle={`${formatCompactNumber(activeRpmTotal)} RPM · ${formatCompactNumber(
          tokenSamples.reduce((sum, value) => sum + value, 0),
        )} tok sampled`}
        footer={
          <>
            <span className="flex min-w-0 items-center gap-1 text-xs tabular-nums text-ink-muted">
              {velocityDeltaPct >= 0 ? (
                <ArrowUpRight className="size-3 shrink-0 text-accent" aria-hidden="true" />
              ) : (
                <ArrowDownRight
                  className="size-3 shrink-0 text-status-critical"
                  aria-hidden="true"
                />
              )}
              <span
                className={cn(
                  'font-mono',
                  velocityDeltaPct >= 0 ? 'text-ink-secondary' : 'text-status-critical',
                )}
              >
                {velocityDeltaPct >= 0 ? '+' : ''}
                {velocityDeltaPct.toFixed(1)}%
              </span>
              <span className="truncate">vs prior half</span>
            </span>
            <Sparkline values={tokenSamples} />
          </>
        }
      />

      <MetricCell
        label="Projected monthly spend"
        value={formatCurrency(projectedMonthlyCostUsd)}
        subtitle={`${formatCurrency(burnPerMinuteUsd)}/min burn · ${formatCurrency(
          monthlySpend,
        )} of ${formatCurrency(monthlyBudget)} cap`}
        footer={
          <div className="flex w-full flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>budget utilization</span>
              <span className={cn('font-mono tabular-nums', percentInkTone(budgetUtilizationPct))}>
                {budgetUtilizationPct.toFixed(1)}%
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-surface-subtle">
              <div
                className={cn('h-full rounded-full', percentBarTone(budgetUtilizationPct))}
                style={{ width: `${budgetUtilizationPct}%` }}
              />
            </div>
          </div>
        }
      />

      <MetricCell
        label="P95 fleet latency"
        value={formatLatency(p95FleetLatencyMs)}
        subtitle={`${nominalKeys} nominal · ${degradedKeys} degraded · ${downKeys} down`}
        footer={
          <>
            <Badge variant={latencyVariant} dot>
              {latencyVariant === 'circuit_open'
                ? 'Threshold breach'
                : latencyVariant === 'degraded'
                  ? 'Elevated'
                  : 'Within SLA'}
            </Badge>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              {points.length} / {selectedWindow}
            </span>
          </>
        }
      />

      <MetricCell
        label="Failover protection"
        value={formatCurrency(failoverSavingsUsd)}
        unit="saved"
        subtitle={
          failoverCount === 0
            ? 'no failovers in window'
            : `${failoverCount} failover${failoverCount === 1 ? '' : 's'} absorbed in ${selectedWindow}`
        }
        footer={
          lastFailoverEvent === null ? (
            <>
              <Badge variant="nominal" dot>
                Chain idle
              </Badge>
              <span className="truncate text-xs text-ink-muted">
                {activePolicy?.name ?? 'no active policy'}
              </span>
            </>
          ) : (
            <>
              <span className="flex min-w-0 items-center gap-1 text-xs text-ink-secondary">
                <Zap className="size-3 shrink-0 text-status-degraded" aria-hidden="true" />
                <span className="truncate">
                  {displayNameFor(lastFailoverEvent.fromModel)} →{' '}
                  {displayNameFor(lastFailoverEvent.toModel)}
                </span>
              </span>
              <span className="shrink-0 font-mono text-xs tabular-nums text-ink-muted">
                {formatRelativeTime(lastFailoverEvent.timestamp)}
              </span>
            </>
          )
        }
      />
    </section>
  );
}
