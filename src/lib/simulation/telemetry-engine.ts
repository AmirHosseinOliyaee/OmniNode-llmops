'use client';

import { useEffect, useRef } from 'react';

import { createSimulatedFailoverTrace } from '@/lib/db/seed';
import { toModelId } from '@/types/common';
import type { ModelId } from '@/types/common';
import type { LLMModelSpec, ProviderVendor } from '@/types/fleet';
import type { FallbackRouteNode } from '@/types/routing';
import type { TokenBurnPoint } from '@/types/telemetry';
import { useFleetStore } from '@/store/use-fleet-store';
import { useRoutingStore } from '@/store/use-routing-store';
import { useTelemetryStore } from '@/store/use-telemetry-store';
import { useTraceStore } from '@/store/use-trace-store';

/** Model traffic reroutes to when the active policy has no healthy node left. */
const DEFAULT_FALLBACK_MODEL_ID: ModelId = toModelId('deepseek-v4.1-flash');

/** Baseline P95 latency per vendor used to synthesise a nominal tick. */
const VENDOR_BASELINE_P95_MS: Readonly<Record<ProviderVendor, number>> = {
  deepseek: 338,
  openai: 806,
  anthropic: 958,
  google: 702,
  groq: 182,
};

const ROLE_RANK: Readonly<Record<FallbackRouteNode['role'], number>> = {
  PRIMARY: 0,
  SECONDARY_FALLBACK: 1,
  TERTIARY_EMERGENCY: 2,
};

const FAILOVER_TRACE_EVERY_N_TICKS = 4;

let hydrationPromise: Promise<void> | null = null;
let tickInFlight = false;
let tickSequence = 0;
let failoverTickCount = 0;
let lastTickTimestamp = 0;

const randomInt = (min: number, max: number): number =>
  min + Math.floor(Math.random() * (max - min + 1));

const nextTimestamp = (): number => {
  lastTickTimestamp = Math.max(Date.now(), lastTickTimestamp + 1);
  return lastTickTimestamp;
};

const orderedFallbackNodes = (
  nodes: readonly FallbackRouteNode[],
): readonly FallbackRouteNode[] =>
  [...nodes].sort((left, right) => ROLE_RANK[left.role] - ROLE_RANK[right.role]);

const buildBurnPoint = (
  model: LLMModelSpec,
  options: { readonly failoverTriggered: boolean; readonly errorCount: number },
): TokenBurnPoint => {
  const promptTokens = randomInt(3_200, 9_800);
  const completionTokens = randomInt(520, 2_600);
  const costUsd =
    (promptTokens / 1_000_000) * model.inputCostPerMillion +
    (completionTokens / 1_000_000) * model.outputCostPerMillion;
  const baseline = VENDOR_BASELINE_P95_MS[model.vendor];

  return {
    timestamp: nextTimestamp(),
    providerVendor: model.vendor,
    modelId: model.id,
    promptTokens,
    completionTokens,
    costUsd: Math.round(costUsd * 1_000_000) / 1_000_000,
    p95LatencyMs: Math.max(
      48,
      baseline + randomInt(-40, 90) + (options.failoverTriggered ? 640 : 0),
    ),
    errorCount: options.errorCount,
    failoverTriggered: options.failoverTriggered,
  };
};

const resolveFallbackModel = (
  nodes: readonly FallbackRouteNode[],
  models: readonly LLMModelSpec[],
  outageVendors: ReadonlySet<ProviderVendor>,
): LLMModelSpec | undefined => {
  const healthyNodeModel = nodes
    .slice(1)
    .map((node) => models.find((model) => model.id === node.modelId))
    .find(
      (model): model is LLMModelSpec =>
        model !== undefined && !outageVendors.has(model.vendor),
    );

  if (healthyNodeModel !== undefined) {
    return healthyNodeModel;
  }

  const preferredFallback = models.find((model) => model.id === DEFAULT_FALLBACK_MODEL_ID);
  if (preferredFallback !== undefined && !outageVendors.has(preferredFallback.vendor)) {
    return preferredFallback;
  }

  return models.find((model) => !outageVendors.has(model.vendor));
};

const runTick = async (): Promise<void> => {
  if (tickInFlight) {
    return;
  }

  tickInFlight = true;

  try {
    tickSequence += 1;

    const telemetry = useTelemetryStore.getState();
    const fleet = useFleetStore.getState();
    const routing = useRoutingStore.getState();
    const traceStore = useTraceStore.getState();

    if (fleet.models.length === 0) {
      return;
    }

    const activePolicy =
      routing.policies.find((policy) => policy.id === routing.selectedPolicyId) ??
      routing.policies.find((policy) => policy.isActive);
    const nodes = activePolicy ? orderedFallbackNodes(activePolicy.nodes) : [];

    const primaryNode = nodes[0];
    const primaryModel =
      (primaryNode
        ? fleet.models.find((model) => model.id === primaryNode.modelId)
        : undefined) ?? fleet.models[tickSequence % fleet.models.length];

    if (primaryModel === undefined) {
      return;
    }

    if (!fleet.chaosOutageVendors.has(primaryModel.vendor)) {
      await telemetry.appendBurnTick(
        buildBurnPoint(primaryModel, { failoverTriggered: false, errorCount: 0 }),
      );
      return;
    }

    const fallbackModel = resolveFallbackModel(nodes, fleet.models, fleet.chaosOutageVendors);
    if (fallbackModel === undefined) {
      return;
    }

    failoverTickCount += 1;

    await telemetry.appendBurnTick(
      buildBurnPoint(fallbackModel, {
        failoverTriggered: true,
        errorCount: randomInt(1, 3),
      }),
    );

    routing.recordFailoverEvent(primaryModel.id, fallbackModel.id, 'HTTP_429');

    if (failoverTickCount % FAILOVER_TRACE_EVERY_N_TICKS === 0) {
      await traceStore.injectSimulatedTrace(
        createSimulatedFailoverTrace(Date.now(), failoverTickCount),
      );
    }
  } catch (error: unknown) {
    console.error('[omninode] telemetry tick failed', error);
  } finally {
    tickInFlight = false;
  }
};

const loadStores = async (): Promise<void> => {
  const telemetry = useTelemetryStore.getState();
  await Promise.all([
    telemetry.hydrateFromDb(),
    useFleetStore.getState().loadFleetData(),
    useTraceStore.getState().loadTraces(),
    useRoutingStore.getState().loadPolicies(),
  ]);
};

/** Single shared hydration promise: survives StrictMode double-mounts. */
const hydrateAllStores = (): Promise<void> => {
  if (hydrationPromise === null) {
    hydrationPromise = loadStores().catch((error: unknown) => {
      hydrationPromise = null;
      throw error;
    });
  }
  return hydrationPromise;
};

/**
 * Drives the local-first telemetry simulation.
 *
 * Mount once near the dashboard shell: it hydrates all four stores from
 * IndexedDB, then appends a burn tick on every simulation interval. When the
 * primary model's vendor is inside a chaos outage, the tick is attributed to the
 * first healthy fallback in the active policy, a failover event is recorded, and
 * every fourth failover also injects a live PARTIAL_RECOVERY trace.
 */
export function useTelemetrySimulationEngine(): void {
  const isHydrated = useTelemetryStore((state) => state.isHydrated);
  const isSimulationRunning = useTelemetryStore((state) => state.isSimulationRunning);
  const simulationSpeedMs = useTelemetryStore((state) => state.simulationSpeedMs);
  const hydrationRequested = useRef(false);

  useEffect(() => {
    if (hydrationRequested.current) {
      return;
    }
    hydrationRequested.current = true;

    void hydrateAllStores().catch((error: unknown) => {
      console.error('[omninode] failed to hydrate telemetry stores', error);
    });
  }, []);

  useEffect(() => {
    if (!isHydrated || !isSimulationRunning) {
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      void runTick();
    }, simulationSpeedMs);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isHydrated, isSimulationRunning, simulationSpeedMs]);
}
