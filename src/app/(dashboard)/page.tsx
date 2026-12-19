'use client';

import Link from 'next/link';
import { AlertTriangle, ArrowUpRight, GitBranch, Shuffle } from 'lucide-react';

import { CostVelocityCards } from '@/components/dashboard/cost-velocity-cards';
import { RateLimitMatrix } from '@/components/dashboard/rate-limit-matrix';
import { TokenBurnChart } from '@/components/dashboard/token-burn-chart';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils/cn';
import {
  formatCompactNumber,
  formatCurrency,
  formatLatency,
  formatRelativeTime,
} from '@/lib/utils/formatters';
import { useFleetStore } from '@/store/use-fleet-store';
import { useRoutingStore } from '@/store/use-routing-store';
import { useTelemetryStore } from '@/store/use-telemetry-store';
import type { ProviderVendor } from '@/types/fleet';

const VENDOR_LABEL: Readonly<Record<ProviderVendor, string>> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  groq: 'Groq',
};

function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading command center">
      <div className="h-7 w-56 rounded bg-surface-subtle" />
      <div className="grid gap-px overflow-hidden rounded-lg border border-hairline bg-hairline sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="h-[132px] bg-surface" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="h-[420px] rounded-lg border border-hairline bg-surface xl:col-span-8" />
        <div className="h-[420px] rounded-lg border border-hairline bg-surface xl:col-span-4" />
        <div className="h-64 rounded-lg border border-hairline bg-surface xl:col-span-12" />
      </div>
    </div>
  );
}

/**
 * Route 1: live command center. Composes the KPI band, the stacked token burn
 * chart with its failover feed, and the fleet saturation matrix.
 */
export default function CommandCenterPage() {
  const isHydrated = useTelemetryStore((state) => state.isHydrated);
  const burnSeries = useTelemetryStore((state) => state.burnSeries);
  const activeRpmTotal = useTelemetryStore((state) => state.activeRpmTotal);
  const activeTpmTotal = useTelemetryStore((state) => state.activeTpmTotal);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);
  const models = useFleetStore((state) => state.models);
  const policies = useRoutingStore((state) => state.policies);
  const selectedPolicyId = useRoutingStore((state) => state.selectedPolicyId);
  const lastFailoverEvent = useRoutingStore((state) => state.lastFailoverEvent);

  if (!isHydrated) {
    return <DashboardSkeleton />;
  }

  const activePolicy =
    policies.find((policy) => policy.id === selectedPolicyId) ??
    policies.find((policy) => policy.isActive) ??
    null;

  const failoverTicks = burnSeries.filter((point) => point.failoverTriggered).slice(-5).reverse();
  const latestTick = burnSeries[burnSeries.length - 1];
  const totalTokens = (latestTick?.promptTokens ?? 0) + (latestTick?.completionTokens ?? 0);

  const displayNameFor = (modelId: string): string =>
    models.find((model) => model.id === modelId)?.displayName ?? modelId;

  const hasActiveIncident = lastFailoverEvent !== null || chaosOutageVendors.size > 0;
  const isOutageActive = chaosOutageVendors.size > 0;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
            Operations
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-semibold leading-tight tracking-[-0.02em] text-ink">
              Command Center
            </h1>
            <Badge variant="info" dot>
              Live
            </Badge>
            {activePolicy !== null ? (
              <Badge variant="neutral">{activePolicy.name}</Badge>
            ) : (
              <Badge variant="degraded">No active policy</Badge>
            )}
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-ink-secondary">
            {formatCompactNumber(activeTpmTotal)} TPM · {formatCompactNumber(activeRpmTotal)} RPM ·{' '}
            {latestTick === undefined
              ? 'awaiting first tick'
              : `last tick ${formatRelativeTime(latestTick.timestamp)}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/traces"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-hairline bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-hairline-strong hover:text-ink"
          >
            <GitBranch className="size-3.5 text-ink-muted" aria-hidden="true" />
            Traces
            <ArrowUpRight className="size-3.5 text-ink-muted" aria-hidden="true" />
          </Link>
          <Link
            href="/routing"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-hairline bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-hairline-strong hover:text-ink"
          >
            <Shuffle className="size-3.5 text-ink-muted" aria-hidden="true" />
            Routing
            <ArrowUpRight className="size-3.5 text-ink-muted" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {hasActiveIncident ? (
        <div
          className={cn(
            'flex flex-wrap items-center gap-2.5 rounded-lg border px-3.5 py-2.5',
            isOutageActive
              ? 'border-status-critical-border bg-status-critical-bg'
              : 'border-status-degraded-border bg-status-degraded-bg',
          )}
          role="status"
        >
          <AlertTriangle
            className={cn(
              'size-3.5 shrink-0',
              isOutageActive ? 'text-status-critical' : 'text-status-degraded',
            )}
            aria-hidden="true"
          />
          <span
            className={cn(
              'min-w-0 flex-1 text-xs tabular-nums',
              isOutageActive ? 'text-status-critical' : 'text-status-degraded',
            )}
          >
            {isOutageActive
              ? `Chaos outage injected on ${Array.from(chaosOutageVendors)
                  .map((vendor) => VENDOR_LABEL[vendor])
                  .join(', ')} — traffic rerouting to ${displayNameFor('deepseek-v4.1-flash')}`
              : lastFailoverEvent !== null
                ? `Failover ${displayNameFor(lastFailoverEvent.fromModel)} → ${displayNameFor(
                    lastFailoverEvent.toModel,
                  )} · ${lastFailoverEvent.reason} · ${formatRelativeTime(
                    lastFailoverEvent.timestamp,
                  )}`
                : 'Routing chain nominal'}
          </span>
          <Link
            href="/routing"
            className="shrink-0 text-xs font-medium underline-offset-2 hover:underline"
          >
            Open configurator →
          </Link>
        </div>
      ) : null}

      <CostVelocityCards />

      <div className="grid gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <TokenBurnChart />
        </div>

        <div className="flex min-w-0 flex-col gap-4 xl:col-span-4">
          <Card className="flex min-h-0 flex-1 flex-col">
            <CardHeader
              actions={
                <span className="font-mono text-xs tabular-nums text-ink-muted">
                  {failoverTicks.length} shown
                </span>
              }
            >
              <CardTitle>Failover feed</CardTitle>
              <p className="mt-0.5 text-xs text-ink-muted">
                Ticks absorbed by the fallback chain
              </p>
            </CardHeader>
            <CardContent className="flex-1 p-0">
              {failoverTicks.length === 0 ? (
                <p className="px-4 py-7 text-xs leading-relaxed text-ink-muted">
                  No failovers recorded in the current buffer. Inject a chaos outage from the
                  command palette to watch the chain engage.
                </p>
              ) : (
                <ul>
                  {failoverTicks.map((point) => (
                    <li
                      key={point.timestamp}
                      className="flex items-center justify-between gap-2 border-b border-hairline px-4 py-2.5 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs text-ink">
                          {VENDOR_LABEL[point.providerVendor]} ·{' '}
                          <span className="font-mono text-xs text-ink-secondary">
                            {point.modelId}
                          </span>
                        </p>
                        <p className="truncate text-xs tabular-nums text-ink-muted">
                          {formatCompactNumber(point.promptTokens + point.completionTokens)} tok ·{' '}
                          {formatLatency(point.p95LatencyMs)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge variant="circuit_open">Failover</Badge>
                        <span className="font-mono text-xs tabular-nums text-ink-muted">
                          {formatRelativeTime(point.timestamp)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
            <div className="border-t border-hairline px-4 py-2.5 text-xs tabular-nums text-ink-muted">
              last tick · {formatCompactNumber(totalTokens)} tok ·{' '}
              {formatCurrency(latestTick?.costUsd ?? 0)}
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Fallback chain</CardTitle>
              <p className="mt-0.5 text-xs text-ink-muted">
                {activePolicy === null ? 'No policy loaded' : activePolicy.name}
              </p>
            </CardHeader>
            <CardContent className="space-y-1.5">
              {activePolicy === null ? (
                <p className="text-xs text-ink-muted">
                  Awaiting routing policies from IndexedDB.
                </p>
              ) : (
                activePolicy.nodes.map((node, index) => (
                  <div
                    key={node.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-hairline bg-surface-subtle/50 px-2.5 py-1.5"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="font-mono text-xs tabular-nums text-ink-muted">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="truncate text-xs text-ink">
                        {displayNameFor(node.modelId)}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs uppercase tracking-[0.06em] text-ink-muted">
                      {node.role.replaceAll('_', ' ')}
                    </span>
                  </div>
                ))
              )}
              {activePolicy !== null ? (
                <p className="pt-1 text-xs leading-relaxed text-ink-muted">
                  triggers:{' '}
                  <span className="font-mono">
                    {activePolicy.triggers
                      .map((trigger) =>
                        trigger.thresholdValue === undefined
                          ? trigger.condition
                          : `${trigger.condition}>${trigger.thresholdValue}`,
                      )
                      .join(' · ')}
                  </span>
                </p>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 xl:col-span-12">
          <RateLimitMatrix />
        </div>
      </div>
    </div>
  );
}
