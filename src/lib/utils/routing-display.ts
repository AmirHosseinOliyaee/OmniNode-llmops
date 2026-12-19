import type { LLMModelSpec, ProviderVendor } from '@/types/fleet';
import type {
  FallbackRouteNode,
  FallbackRouteRole,
  FallbackRoutingPolicy,
  RoutingTriggerRule,
  TriggerConditionType,
} from '@/types/routing';
import { formatLatency } from './formatters';

/** Chain position used to sort nodes before they are rendered or probed. */
export const ROLE_ORDER: Readonly<Record<FallbackRouteRole, number>> = {
  PRIMARY: 0,
  SECONDARY_FALLBACK: 1,
  TERTIARY_EMERGENCY: 2,
};

/** Title case role names; the raw enum is never rendered. */
export const ROLE_LABEL: Readonly<Record<FallbackRouteRole, string>> = {
  PRIMARY: 'Primary',
  SECONDARY_FALLBACK: 'Secondary',
  TERTIARY_EMERGENCY: 'Tertiary',
};

/** Display order of the trigger matrix rows. */
export const TRIGGER_ORDER: readonly TriggerConditionType[] = [
  'HTTP_429',
  'HTTP_5XX',
  'LATENCY_EXCEEDS_MS',
  'BUDGET_EXCEEDED',
];

/** Title case trigger names. */
export const TRIGGER_LABEL: Readonly<Record<TriggerConditionType, string>> = {
  HTTP_429: 'HTTP 429',
  HTTP_5XX: 'HTTP 5XX',
  LATENCY_EXCEEDS_MS: 'Latency threshold',
  BUDGET_EXCEEDED: 'Budget cap',
};

/** One-line technical explanation shown next to each trigger toggle. */
export const TRIGGER_DESCRIPTION: Readonly<Record<TriggerConditionType, string>> = {
  HTTP_429: 'Upstream rate limit exhausted — fail over instead of retrying in place.',
  HTTP_5XX: 'Provider-side server errors or gateway timeouts on the primary node.',
  LATENCY_EXCEEDS_MS: 'Rolling P95 latency breaches the configured millisecond budget.',
  BUDGET_EXCEEDED: 'Monthly spend on the node crosses the configured USD cap.',
};

/** Default thresholds applied when a trigger is enabled from the editor. */
export const TRIGGER_DEFAULT_THRESHOLD: Readonly<Record<TriggerConditionType, number | null>> = {
  HTTP_429: null,
  HTTP_5XX: null,
  LATENCY_EXCEEDS_MS: 1_800,
  BUDGET_EXCEEDED: 250,
};

/** Resolves the model behind a node, if the catalog still carries it. */
export function resolveNodeModel(
  node: FallbackRouteNode,
  models: readonly LLMModelSpec[],
): LLMModelSpec | undefined {
  return models.find((model) => model.id === node.modelId);
}

/** Returns nodes in chain order without mutating the policy record. */
export function orderedNodes(nodes: readonly FallbackRouteNode[]): readonly FallbackRouteNode[] {
  return [...nodes].sort((left, right) => ROLE_ORDER[left.role] - ROLE_ORDER[right.role]);
}

/**
 * Node currently serving traffic: the first chain position whose vendor is not
 * inside an injected outage. Mirrors the telemetry engine's routing decision.
 */
export function resolveServingNode(
  nodes: readonly FallbackRouteNode[],
  models: readonly LLMModelSpec[],
  outageVendors: ReadonlySet<ProviderVendor>,
): FallbackRouteNode | null {
  return (
    orderedNodes(nodes).find((node) => {
      const model = resolveNodeModel(node, models);
      return model !== undefined && !outageVendors.has(model.vendor);
    }) ?? null
  );
}

/**
 * Compact failover condition summary for the DAG connectors, e.g.
 * `429 · 5XX · >1.8s`.
 */
export function summarizeTriggers(triggers: readonly RoutingTriggerRule[]): string {
  if (triggers.length === 0) {
    return 'no triggers';
  }

  return triggers
    .map((trigger) => {
      switch (trigger.condition) {
        case 'HTTP_429':
          return '429';
        case 'HTTP_5XX':
          return '5XX';
        case 'LATENCY_EXCEEDS_MS':
          return `>${formatLatency(trigger.thresholdValue ?? TRIGGER_DEFAULT_THRESHOLD.LATENCY_EXCEEDS_MS ?? 0)}`;
        case 'BUDGET_EXCEEDED':
          return 'budget';
      }
    })
    .join(' · ');
}

/** Chain position of a vendor inside a policy, used by the fault-injection grid. */
export function vendorChainPosition(
  policy: FallbackRoutingPolicy | undefined,
  models: readonly LLMModelSpec[],
  vendor: ProviderVendor,
): { readonly role: FallbackRouteRole; readonly index: number } | null {
  if (policy === undefined) {
    return null;
  }

  const chain = orderedNodes(policy.nodes);
  const index = chain.findIndex((node) => resolveNodeModel(node, models)?.vendor === vendor);
  const node = index >= 0 ? chain[index] : undefined;

  return node === undefined ? null : { role: node.role, index };
}
