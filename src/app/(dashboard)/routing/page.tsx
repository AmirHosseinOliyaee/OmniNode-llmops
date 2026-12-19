'use client';

import { useEffect, useMemo } from 'react';
import { AlertTriangle, Shuffle } from 'lucide-react';

import { ChaosSimulatorPanel } from '@/components/routing/chaos-simulator-panel';
import { FallbackDagCanvas } from '@/components/routing/fallback-dag-canvas';
import { RoutingPolicyEditor } from '@/components/routing/routing-policy-editor';
import { Badge } from '@/components/ui/badge';
import { resolveServingNode } from '@/lib/utils/routing-display';
import { useFleetStore } from '@/store/use-fleet-store';
import { useRoutingStore } from '@/store/use-routing-store';
import { useTelemetryStore } from '@/store/use-telemetry-store';

function RoutingSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading routing configuration">
      <div className="h-7 w-72 rounded bg-surface-subtle" />
      <div className="h-[248px] rounded-lg border border-hairline bg-surface" />
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="h-[520px] rounded-lg border border-hairline bg-surface lg:col-span-5" />
        <div className="h-[520px] rounded-lg border border-hairline bg-surface lg:col-span-7" />
      </div>
    </div>
  );
}

/**
 * Route 4: fallback routing control room.
 *
 * Puts the live chain first, then the policy/trigger editor beside the chaos
 * console. The banner surfaces the consequence of injected faults: which vendor
 * is faulted and which node traffic is actually served by right now.
 */
export default function RoutingPage() {
  const isHydrated = useTelemetryStore((state) => state.isHydrated);
  const models = useFleetStore((state) => state.models);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);
  const policies = useRoutingStore((state) => state.policies);
  const selectedPolicyId = useRoutingStore((state) => state.selectedPolicyId);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([
      useTelemetryStore.getState().hydrateFromDb(),
      useFleetStore.getState().loadFleetData(),
      useRoutingStore.getState().loadPolicies(),
    ]).catch((error: unknown) => {
      if (!cancelled) {
        console.error('[omninode] failed to load routing configuration', error);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const policy =
    policies.find((candidate) => candidate.id === selectedPolicyId) ??
    policies.find((candidate) => candidate.isActive) ??
    policies[0];

  const servingNode = useMemo(
    () =>
      policy === undefined ? null : resolveServingNode(policy.nodes, models, chaosOutageVendors),
    [policy, models, chaosOutageVendors],
  );

  const servingModel =
    servingNode === undefined || servingNode === null
      ? undefined
      : models.find((model) => model.id === servingNode.modelId);

  if (!isHydrated) {
    return <RoutingSkeleton />;
  }

  const outageVendors = Array.from(chaosOutageVendors);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
            Reliability
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-semibold leading-tight tracking-[-0.02em] text-ink">
              Fallback Routing &amp; Chaos Control
            </h1>
            {policy === undefined ? null : (
              <Badge variant="info" mono>
                {policy.name}
              </Badge>
            )}
            {outageVendors.length > 0 ? (
              <Badge variant="circuit_open" dot>
                {outageVendors.length} live fault{outageVendors.length === 1 ? '' : 's'}
              </Badge>
            ) : (
              <Badge variant="nominal" dot>
                No injected faults
              </Badge>
            )}
          </div>
          <p className="mt-1.5 text-xs text-ink-secondary">
            Tier models, tune timeout budgets and prove failover under deterministic provider
            faults.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-md border border-hairline bg-surface px-2.5 py-1.5">
          <Shuffle className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
          <span className="text-xs text-ink-muted">
            serving node{' '}
            <span className="font-mono tabular-nums text-ink">
              {servingModel?.displayName ?? 'none'}
            </span>
          </span>
        </div>
      </header>

      {outageVendors.length === 0 ? null : (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-status-degraded-border bg-status-degraded-bg px-3 py-2.5"
        >
          <AlertTriangle
            className="mt-0.5 size-3.5 shrink-0 text-status-degraded"
            aria-hidden="true"
          />
          <p className="text-xs leading-relaxed text-status-degraded">
            Chaos injected on{' '}
            <span className="font-medium">{outageVendors.join(', ')}</span>. Traffic is
            automatically rerouting to{' '}
            <span className="font-medium">{servingModel?.displayName ?? 'no healthy node'}</span>{' '}
            under{' '}
            <span className="font-mono tabular-nums">
              {policy === undefined ? 'no policy' : policy.name}
            </span>
            . Every dashboard surface reflects the reroute on the next telemetry tick.
          </p>
        </div>
      )}

      <FallbackDagCanvas />

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <RoutingPolicyEditor />
        </div>
        <div className="lg:col-span-7">
          <ChaosSimulatorPanel />
        </div>
      </div>
    </div>
  );
}
