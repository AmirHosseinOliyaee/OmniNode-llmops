'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils/cn';
import {
  formatCompactNumber,
  formatCurrency,
  formatLatency,
} from '@/lib/utils/formatters';
import { useTelemetryStore } from '@/store/use-telemetry-store';
import type { TimeWindow } from '@/types/common';
import type { ProviderVendor } from '@/types/fleet';
import type { TokenBurnPoint } from '@/types/telemetry';

export const WINDOW_DURATION_MS: Readonly<Record<TimeWindow, number>> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '24h': 86_400_000,
};

const WINDOW_OPTIONS: readonly TimeWindow[] = ['1m', '5m', '15m', '1h', '24h'];

type VendorFilter = 'all' | ProviderVendor;

const VENDOR_OPTIONS: readonly { readonly value: VendorFilter; readonly label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'deepseek', label: 'deepseek' },
  { value: 'openai', label: 'openai' },
  { value: 'anthropic', label: 'anthropic' },
  { value: 'google', label: 'google' },
  { value: 'groq', label: 'groq' },
];

const VENDOR_LABEL: Readonly<Record<ProviderVendor, string>> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  groq: 'Groq',
};

interface ChartDatum {
  readonly timestamp: number;
  readonly label: string;
  readonly providerVendor: ProviderVendor;
  readonly modelId: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly costUsd: number;
  readonly p95LatencyMs: number;
  readonly failoverTriggered: boolean;
}

const formatBucketLabel = (timestamp: number, window: TimeWindow): string => {
  const date = new Date(timestamp);
  if (window === '24h') {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
};

const isChartDatum = (value: unknown): value is ChartDatum => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Readonly<Record<string, unknown>>;
  return (
    typeof candidate.timestamp === 'number' &&
    typeof candidate.promptTokens === 'number' &&
    typeof candidate.completionTokens === 'number' &&
    typeof candidate.providerVendor === 'string'
  );
};

interface BurnTooltipProps {
  readonly active?: boolean;
  readonly payload?: readonly { readonly payload?: unknown }[];
}

/** Flat hairline tooltip: full tick breakdown with a failover badge. */
function BurnTooltip({ active, payload }: BurnTooltipProps) {
  const datum = payload?.[0]?.payload;
  if (active !== true || !isChartDatum(datum)) {
    return null;
  }

  const time = new Date(datum.timestamp).toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="min-w-[196px] rounded-md border border-hairline bg-surface px-3 py-2.5 shadow-[0_8px_24px_-8px_rgba(16,18,22,0.18)] dark:shadow-[0_8px_24px_-8px_rgba(0,0,0,0.7)]">
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-hairline pb-1.5">
        <span className="font-mono text-xs tabular-nums text-ink">{time}</span>
        <span className="text-xs uppercase tracking-[0.08em] text-ink-muted">
          {VENDOR_LABEL[datum.providerVendor]}
        </span>
      </div>
      <p className="mb-2 truncate font-mono text-xs text-ink-muted">{datum.modelId}</p>
      <dl className="space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-ink-muted">prompt</dt>
          <dd className="font-mono text-ink">{formatCompactNumber(datum.promptTokens)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-ink-muted">completion</dt>
          <dd className="font-mono text-ink">{formatCompactNumber(datum.completionTokens)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-ink-muted">cost</dt>
          <dd className="font-mono text-ink">{formatCurrency(datum.costUsd)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-ink-muted">p95</dt>
          <dd className="font-mono text-ink-secondary">{formatLatency(datum.p95LatencyMs)}</dd>
        </div>
      </dl>
      {datum.failoverTriggered ? (
        <div className="mt-2 border-t border-hairline pt-2">
          <Badge variant="circuit_open" dot>
            Failover tick
          </Badge>
        </div>
      ) : null}
    </div>
  );
}

/** No-op store subscription used only to detect client mount after hydration. */
const subscribeToNothing = (): (() => void) => () => {};

/**
 * Stacked prompt vs. completion token velocity. Recharts is only rendered after
 * mount so the responsive container never measures during SSR.
 */
export function TokenBurnChart() {
  const burnSeries = useTelemetryStore((state) => state.burnSeries);
  const selectedWindow = useTelemetryStore((state) => state.selectedWindow);
  const setTimeWindow = useTelemetryStore((state) => state.setTimeWindow);

  const [vendorFilter, setVendorFilter] = useState<VendorFilter>('all');
  const isMounted = useSyncExternalStore(subscribeToNothing, () => true, () => false);

  const data = useMemo<readonly ChartDatum[]>(() => {
    const lastPoint = burnSeries[burnSeries.length - 1];
    if (lastPoint === undefined) {
      return [];
    }

    const cutoff = lastPoint.timestamp - WINDOW_DURATION_MS[selectedWindow];

    return burnSeries
      .filter((point) => point.timestamp >= cutoff)
      .filter((point) => vendorFilter === 'all' || point.providerVendor === vendorFilter)
      .map((point: TokenBurnPoint) => ({
        timestamp: point.timestamp,
        label: formatBucketLabel(point.timestamp, selectedWindow),
        providerVendor: point.providerVendor,
        modelId: point.modelId,
        promptTokens: point.promptTokens,
        completionTokens: point.completionTokens,
        costUsd: point.costUsd,
        p95LatencyMs: point.p95LatencyMs,
        failoverTriggered: point.failoverTriggered,
      }));
  }, [burnSeries, selectedWindow, vendorFilter]);

  const totalPrompt = data.reduce((sum, datum) => sum + datum.promptTokens, 0);
  const totalCompletion = data.reduce((sum, datum) => sum + datum.completionTokens, 0);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        actions={
          <div
            className="flex items-center gap-0.5 rounded-md border border-hairline bg-surface-subtle p-0.5"
            role="group"
            aria-label="Telemetry time window"
          >
            {WINDOW_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setTimeWindow(option)}
                aria-pressed={selectedWindow === option}
                className={cn(
                  'rounded px-2 py-0.5 font-mono text-xs tabular-nums transition-colors',
                  selectedWindow === option
                    ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(16,18,22,0.06)]'
                    : 'text-ink-muted hover:text-ink-secondary',
                )}
              >
                {option}
              </button>
            ))}
          </div>
        }
      >
        <CardTitle>Token burn velocity</CardTitle>
        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs tabular-nums">
          <span className="flex items-center gap-1.5 text-ink-muted">
            <span className="size-[6px] rounded-full bg-[var(--chart-prompt)]" aria-hidden="true" />
            prompt
            <span className="font-mono text-ink">{formatCompactNumber(totalPrompt)}</span>
          </span>
          <span className="flex items-center gap-1.5 text-ink-muted">
            <span
              className="size-[6px] rounded-full bg-[var(--chart-completion)]"
              aria-hidden="true"
            />
            completion
            <span className="font-mono text-ink">{formatCompactNumber(totalCompletion)}</span>
          </span>
          <span className="font-mono text-ink-muted">{data.length} ticks</span>
        </div>
      </CardHeader>

      <div className="flex flex-wrap items-center gap-1 border-b border-hairline px-4 py-2">
        {VENDOR_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setVendorFilter(option.value)}
            aria-pressed={vendorFilter === option.value}
            className={cn(
              'rounded border px-1.5 py-0.5 text-xs transition-colors',
              vendorFilter === option.value
                ? 'border-hairline-strong bg-surface-subtle font-medium text-ink'
                : 'border-transparent text-ink-muted hover:text-ink-secondary',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <CardContent className="flex-1 px-1.5 pb-2 pt-3">
        <div className="h-[300px] w-full">
          {data.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-md border border-dashed border-hairline bg-surface-subtle/30 px-4 text-center">
              <p className="text-xs font-medium text-ink">No burn samples in this window</p>
              <p className="mt-1 text-xs text-ink-muted">
                Widen the time window or switch the vendor filter back to All.
              </p>
            </div>
          ) : isMounted ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={[...data]} margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="omninode-prompt-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-prompt)" stopOpacity={0.1} />
                    <stop offset="100%" stopColor="var(--chart-prompt)" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="omninode-completion-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-completion)" stopOpacity={0.1} />
                    <stop offset="100%" stopColor="var(--chart-completion)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="var(--chart-axis)"
                  tickLine={false}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 16, fontFamily: 'var(--font-barlow-condensed)' }}
                  minTickGap={36}
                  interval="preserveStartEnd"
                />
                <YAxis
                  stroke="var(--chart-axis)"
                  tickLine={false}
                  axisLine={false}
                  width={54}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 16, fontFamily: 'var(--font-barlow-condensed)' }}
                  tickFormatter={(value: number) => formatCompactNumber(value)}
                />
                <RechartsTooltip
                  content={<BurnTooltip />}
                  cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '3 3', strokeOpacity: 0.5 }}
                />
                <Area
                  type="monotone"
                  dataKey="promptTokens"
                  stackId="tokens"
                  name="Prompt tokens"
                  stroke="var(--chart-prompt)"
                  strokeWidth={1.5}
                  fill="url(#omninode-prompt-fill)"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="completionTokens"
                  stackId="tokens"
                  name="Completion tokens"
                  stroke="var(--chart-completion)"
                  strokeWidth={1.5}
                  fill="url(#omninode-completion-fill)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full w-full rounded bg-surface-subtle/60" />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
