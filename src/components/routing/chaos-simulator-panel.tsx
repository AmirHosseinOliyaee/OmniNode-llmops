'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, ExternalLink, Pause, Power, RotateCcw, Zap } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { createSimulatedFailoverTrace } from '@/lib/db/seed';
import { cn } from '@/lib/utils/cn';
import { formatCurrency, formatLatency, formatRelativeTime } from '@/lib/utils/formatters';
import { VENDOR_LABEL, VENDOR_ORDER } from '@/lib/utils/fleet-display';
import {
  orderedNodes,
  resolveNodeModel,
  ROLE_LABEL,
  summarizeTriggers,
  vendorChainPosition,
} from '@/lib/utils/routing-display';
import { useFleetStore } from '@/store/use-fleet-store';
import { useRoutingStore } from '@/store/use-routing-store';
import { useTelemetryStore } from '@/store/use-telemetry-store';
import { useTraceStore } from '@/store/use-trace-store';
import type { TraceId } from '@/types/common';
import type { LLMModelSpec, ProviderVendor, TokenBurnPoint } from '@/types/fleet';
import type { TriggerConditionType } from '@/types/routing';

const PROBE_PROMPT_TOKENS = 3_640;
const PROBE_COMPLETION_TOKENS = 948;
const FAILOVER_FEED_LIMIT = 6;

const formatClock = (timestamp: number): string => {
  const date = new Date(timestamp);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
};

const probeCostUsd = (model: LLMModelSpec): number =>
  Math.round(
    ((PROBE_PROMPT_TOKENS / 1_000_000) * model.inputCostPerMillion +
      (PROBE_COMPLETION_TOKENS / 1_000_000) * model.outputCostPerMillion) *
      1_000_000,
  ) / 1_000_000;

interface ProbeResult {
  readonly traceId: TraceId;
  readonly fromModel: LLMModelSpec;
  readonly toModel: LLMModelSpec;
  readonly reason: TriggerConditionType;
  readonly elapsedMs: number;
}

/**
 * Fault-injection console for the fallback chain.
 *
 * Toggling a vendor outage writes straight into the fleet store, which the
 * telemetry engine reads on its next tick — traffic reroutes to the first
 * healthy chain node across every dashboard surface. The probe button performs
 * one deterministic failover: it records the event, appends a burn tick and
 * injects a live PARTIAL_RECOVERY trace that can be opened in the waterfall.
 */
export function ChaosSimulatorPanel() {
  const models = useFleetStore((state) => state.models);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);
  const toggleVendorChaosOutage = useFleetStore((state) => state.toggleVendorChaosOutage);

  const policies = useRoutingStore((state) => state.policies);
  const selectedPolicyId = useRoutingStore((state) => state.selectedPolicyId);
  const lastFailoverEvent = useRoutingStore((state) => state.lastFailoverEvent);
  const recordFailoverEvent = useRoutingStore((state) => state.recordFailoverEvent);

  const burnSeries = useTelemetryStore((state) => state.burnSeries);
  const appendBurnTick = useTelemetryStore((state) => state.appendBurnTick);
  const isSimulationRunning = useTelemetryStore((state) => state.isSimulationRunning);
  const isHydrated = useTelemetryStore((state) => state.isHydrated);

  const injectSimulatedTrace = useTraceStore((state) => state.injectSimulatedTrace);
  const { toast } = useToast();

  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const probeSequence = useRef(0);

  const policy =
    policies.find((candidate) => candidate.id === selectedPolicyId) ??
    policies.find((candidate) => candidate.isActive) ??
    policies[0];

  const chain = useMemo(() => (policy === undefined ? [] : orderedNodes(policy.nodes)), [policy]);

  const [primaryNode] = chain;
  const primaryModel =
    primaryNode === undefined ? undefined : resolveNodeModel(primaryNode, models);
  const fallbackModel = chain
    .slice(1)
    .map((node) => resolveNodeModel(node, models))
    .find(
      (model): model is LLMModelSpec =>
        model !== undefined && !chaosOutageVendors.has(model.vendor),
    );

  const failoverTicks = useMemo(
    () =>
      burnSeries
        .filter((point) => point.failoverTriggered)
        .slice(-FAILOVER_FEED_LIMIT)
        .reverse(),
    [burnSeries],
  );

  const setVendorOutage = (vendor: ProviderVendor, shouldBeDown: boolean): void => {
    if (chaosOutageVendors.has(vendor) !== shouldBeDown) {
      toggleVendorChaosOutage(vendor);
    }
  };

  const handleToggleFault = (vendor: ProviderVendor): void => {
    const isDown = chaosOutageVendors.has(vendor);
    toggleVendorChaosOutage(vendor);
    toast({
      title: isDown ? 'Provider restored' : 'Provider fault injected',
      description: isDown
        ? `${VENDOR_LABEL[vendor]} returning to the healthy pool`
        : `${VENDOR_LABEL[vendor]} marked outage · traffic rerouting to fallback`,
      tone: isDown ? 'nominal' : 'critical',
    });
  };

  const injectPrimaryOutage = (): void => {
    const vendor = primaryModel?.vendor ?? models[0]?.vendor ?? null;
    if (vendor === null) {
      return;
    }
    setVendorOutage(vendor, true);
    toast({
      title: 'Primary outage injected',
      description: `${VENDOR_LABEL[vendor]} marked outage · fallback chain engages`,
      tone: 'critical',
    });
  };

  const injectStorm = (): void => {
    setVendorOutage('openai', true);
    setVendorOutage('anthropic', true);
    toast({
      title: 'Multi-provider storm injected',
      description: 'OpenAI and Anthropic marked down · traffic rerouting',
      tone: 'critical',
    });
  };

  const restoreAll = (): void => {
    const hadFaults = chaosOutageVendors.size > 0;
    VENDOR_ORDER.forEach((vendor) => setVendorOutage(vendor, false));
    if (hadFaults) {
      toast({
        title: 'Providers restored',
        description: 'All vendors returned to the healthy pool',
        tone: 'nominal',
      });
    }
  };

  const runProbe = async (): Promise<void> => {
    if (isProbing) {
      return;
    }
    setProbeError(null);

    if (primaryModel === undefined) {
      setProbeError('No routing policy is loaded, so there is no primary node to fail over from.');
      return;
    }
    if (fallbackModel === undefined) {
      setProbeError('Every fallback node is inside an injected outage. Restore a provider first.');
      return;
    }

    setIsProbing(true);
    const startedAt = Date.now();
    const reason: TriggerConditionType = chaosOutageVendors.has(primaryModel.vendor)
      ? 'HTTP_429'
      : 'LATENCY_EXCEEDS_MS';

    try {
      const point: TokenBurnPoint = {
        timestamp: startedAt,
        providerVendor: fallbackModel.vendor,
        modelId: fallbackModel.id,
        promptTokens: PROBE_PROMPT_TOKENS,
        completionTokens: PROBE_COMPLETION_TOKENS,
        costUsd: probeCostUsd(fallbackModel),
        p95LatencyMs: 412 + PROBE_COMPLETION_TOKENS,
        errorCount: 1,
        failoverTriggered: true,
      };

      await appendBurnTick(point);
      recordFailoverEvent(primaryModel.id, fallbackModel.id, reason);

      probeSequence.current += 1;
      const trace = createSimulatedFailoverTrace(startedAt, probeSequence.current);
      await injectSimulatedTrace(trace);

      setProbeResult({
        traceId: trace.id,
        fromModel: primaryModel,
        toModel: fallbackModel,
        reason,
        elapsedMs: Date.now() - startedAt,
      });
      toast({
        title: 'Failover probe executed',
        description: `${primaryModel.displayName} → ${fallbackModel.displayName} · ${reason}`,
        tone: 'degraded',
      });
    } catch (error: unknown) {
      console.error('[omninode] failover probe failed', error);
      setProbeError('The failover probe could not be recorded. Retry once IndexedDB settles.');
    } finally {
      setIsProbing(false);
    }
  };

  return (
    <Card>
      <CardHeader
        actions={
          <>
            {isSimulationRunning ? (
              <Badge variant="nominal" dot>
                Simulation live
              </Badge>
            ) : (
              <Badge variant="degraded" dot>
                <Pause className="size-2.5" aria-hidden="true" />
                Simulation paused
              </Badge>
            )}
            <Badge variant={chaosOutageVendors.size > 0 ? 'circuit_open' : 'neutral'} mono>
              {chaosOutageVendors.size} fault{chaosOutageVendors.size === 1 ? '' : 's'}
            </Badge>
          </>
        }
      >
        <CardTitle>Chaos Simulator</CardTitle>
        <p className="mt-0.5 text-xs text-ink-muted">
          Inject provider faults to watch deterministic failover execute
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
              Provider fault injection
            </p>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              triggers {summarizeTriggers(policy?.triggers ?? [])}
            </span>
          </div>

          <ul className="divide-y divide-hairline overflow-hidden rounded-md border border-hairline bg-surface">
            {VENDOR_ORDER.map((vendor) => {
              const isDown = chaosOutageVendors.has(vendor);
              const position = vendorChainPosition(policy, models, vendor);
              return (
                <li
                  key={vendor}
                  className={cn(
                    'flex items-center justify-between gap-2 px-2.5 py-2',
                    isDown && 'bg-status-critical-bg/50',
                  )}
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'size-[5px] shrink-0 rounded-full',
                          isDown ? 'bg-status-critical-bar' : 'bg-status-nominal-bar',
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate text-xs font-medium text-ink">
                        {VENDOR_LABEL[vendor]}
                      </span>
                      {isDown ? (
                        <span className="font-mono text-xs uppercase tracking-[0.06em] text-status-critical">
                          outage
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 truncate pl-[11px] text-xs text-ink-muted">
                      {position === null
                        ? 'Not in the active chain'
                        : `${ROLE_LABEL[position.role]} in active policy`}
                    </p>
                  </div>

                  <Button
                    variant={isDown ? 'danger' : 'outline'}
                    size="sm"
                    onClick={() => handleToggleFault(vendor)}
                    aria-pressed={isDown}
                    aria-label={`${isDown ? 'Restore' : 'Fault'} ${VENDOR_LABEL[vendor]}`}
                    leadingIcon={
                      isDown ? (
                        <RotateCcw className="size-3" aria-hidden="true" />
                      ) : (
                        <Power className="size-3" aria-hidden="true" />
                      )
                    }
                  >
                    {isDown ? 'Restore' : 'Inject fault'}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
            One-click presets
          </p>
          <div className="grid gap-1.5 sm:grid-cols-3">
            <Button
              variant="secondary"
              size="sm"
              className="justify-start"
              onClick={injectPrimaryOutage}
              disabled={primaryModel === undefined}
              leadingIcon={<Zap className="size-3" aria-hidden="true" />}
            >
              Inject Primary Outage
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="justify-start"
              onClick={injectStorm}
              leadingIcon={<AlertTriangle className="size-3" aria-hidden="true" />}
            >
              Multi-Provider Storm
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="justify-start"
              onClick={restoreAll}
              disabled={chaosOutageVendors.size === 0}
              leadingIcon={<RotateCcw className="size-3" aria-hidden="true" />}
            >
              Restore All Healthy
            </Button>
          </div>
        </div>

        <div className="space-y-2 border-t border-hairline pt-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
                Failover probe
              </p>
              <p className="mt-0.5 truncate text-xs text-ink-muted">
                {primaryModel === undefined
                  ? 'Awaiting a routing policy'
                  : `${primaryModel.displayName} → ${fallbackModel?.displayName ?? 'no healthy fallback'}`}
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void runProbe()}
              disabled={isProbing || !isHydrated || primaryModel === undefined}
              leadingIcon={<ArrowRight className="size-3" aria-hidden="true" />}
            >
              {isProbing ? 'Running probe…' : 'Run Failover Probe'}
            </Button>
          </div>

          {probeError === null ? null : (
            <p className="rounded-md border border-status-critical-border bg-status-critical-bg px-2.5 py-1.5 text-xs text-status-critical">
              {probeError}
            </p>
          )}

          {probeResult === null ? null : (
            <div className="rounded-md border border-status-degraded-border bg-status-degraded-bg px-2.5 py-2">
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-status-degraded">
                <span className="font-medium">{probeResult.fromModel.displayName}</span>
                <ArrowRight className="size-3" aria-hidden="true" />
                <span className="font-medium">{probeResult.toModel.displayName}</span>
                <span className="font-mono text-xs tabular-nums">
                  {probeResult.reason} · {probeResult.elapsedMs}ms
                </span>
              </p>
              <Link
                href={`/traces/${probeResult.traceId}`}
                className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-status-degraded underline decoration-status-degraded-border underline-offset-2 transition-colors hover:decoration-status-degraded"
              >
                Inspect injected trace
                <ExternalLink className="size-2.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>

        <div className="space-y-1.5 border-t border-hairline pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
              Failover event feed
            </p>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              {failoverTicks.length} reroutes
            </span>
          </div>

          {lastFailoverEvent === null && failoverTicks.length === 0 ? (
            <p className="rounded-md border border-dashed border-hairline px-2.5 py-3 text-center text-xs text-ink-muted">
              No failover recorded yet. Inject a fault and run a probe.
            </p>
          ) : (
            <ul className="space-y-1">
              {lastFailoverEvent === null ? null : (
                <li className="flex items-center justify-between gap-2 rounded-md border border-hairline bg-surface-subtle/60 px-2.5 py-1.5">
                  <span className="min-w-0 truncate text-xs text-ink">
                    <span className="font-medium">
                      {models.find((model) => model.id === lastFailoverEvent.fromModel)
                        ?.displayName ?? lastFailoverEvent.fromModel}
                    </span>
                    <span className="text-ink-muted"> → </span>
                    <span className="font-medium">
                      {models.find((model) => model.id === lastFailoverEvent.toModel)
                        ?.displayName ?? lastFailoverEvent.toModel}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-ink-muted">
                    {lastFailoverEvent.reason}
                  </span>
                </li>
              )}

              {failoverTicks.map((tick) => (
                <li
                  key={tick.timestamp}
                  className="flex items-center justify-between gap-2 px-1 py-1 text-xs"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="font-mono tabular-nums text-ink-muted">
                      {formatClock(tick.timestamp)}
                    </span>
                    <span className="h-2.5 w-px bg-hairline" aria-hidden="true" />
                    <span className="truncate text-ink-secondary">
                      {VENDOR_LABEL[tick.providerVendor]}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 font-mono tabular-nums text-ink-muted">
                    <span>{formatLatency(tick.p95LatencyMs)}</span>
                    <span>{formatCurrency(tick.costUsd)}</span>
                    <span className="text-ink-muted/70">
                      {formatRelativeTime(tick.timestamp)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
