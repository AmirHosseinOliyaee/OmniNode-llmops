'use client';

import { create } from 'zustand';

import { getDatabase } from '@/lib/db/dexie';
import { ensureSeededDatabase } from '@/lib/db/seed';
import type { ModelId, PolicyId } from '@/types/common';
import type {
  FallbackRouteNode,
  FallbackRouteRole,
  FallbackRoutingPolicy,
  RoutingTriggerRule,
  TriggerConditionType,
} from '@/types/routing';

export interface FailoverEvent {
  readonly timestamp: number;
  readonly fromModel: ModelId;
  readonly toModel: ModelId;
  readonly reason: TriggerConditionType;
}

export interface RoutingStoreState {
  readonly policies: readonly FallbackRoutingPolicy[];
  readonly selectedPolicyId: PolicyId | null;
  readonly lastFailoverEvent: FailoverEvent | null;

  readonly loadPolicies: () => Promise<void>;
  readonly selectPolicy: (policyId: PolicyId) => void;
  readonly setActivePolicy: (policyId: PolicyId) => Promise<void>;
  readonly reorderFallbackNodes: (
    policyId: PolicyId,
    orderedNodeIds: readonly string[],
  ) => Promise<void>;
  readonly updateNodeTimeout: (
    policyId: PolicyId,
    nodeId: string,
    timeoutMs: number,
  ) => Promise<void>;
  readonly toggleTriggerCondition: (
    policyId: PolicyId,
    rule: RoutingTriggerRule,
  ) => Promise<void>;
  readonly updateTriggerThreshold: (
    policyId: PolicyId,
    condition: TriggerConditionType,
    thresholdValue: number,
  ) => Promise<void>;
  readonly recordFailoverEvent: (
    fromModel: ModelId,
    toModel: ModelId,
    reason: TriggerConditionType,
  ) => void;
}

const MIN_TIMEOUT_MS = 50;
const MAX_TIMEOUT_MS = 120_000;
const MIN_THRESHOLD = 0;
const MAX_THRESHOLD = 1_000_000;

/** Position in the fallback chain decides the node role. */
const roleForIndex = (index: number): FallbackRouteRole => {
  if (index === 0) {
    return 'PRIMARY';
  }
  if (index === 1) {
    return 'SECONDARY_FALLBACK';
  }
  return 'TERTIARY_EMERGENCY';
};

const persistPolicy = async (policy: FallbackRoutingPolicy): Promise<void> => {
  await getDatabase().routingPolicies.put({ ...policy, nodes: [...policy.nodes] });
};

const replacePolicy = (
  policies: readonly FallbackRoutingPolicy[],
  nextPolicy: FallbackRoutingPolicy,
): readonly FallbackRoutingPolicy[] =>
  policies.map((policy) => (policy.id === nextPolicy.id ? nextPolicy : policy));

const withPolicy = (
  policies: readonly FallbackRoutingPolicy[],
  policyId: PolicyId,
  transform: (policy: FallbackRoutingPolicy) => readonly FallbackRouteNode[] | null,
): FallbackRoutingPolicy | null => {
  const current = policies.find((policy) => policy.id === policyId);
  if (current === undefined) {
    return null;
  }
  const nodes = transform(current);
  if (nodes === null) {
    return current;
  }
  return { ...current, nodes, updatedAt: Date.now() };
};

export const useRoutingStore = create<RoutingStoreState>()((set, get) => ({
  policies: [],
  selectedPolicyId: null,
  lastFailoverEvent: null,

  loadPolicies: async () => {
    await ensureSeededDatabase();
    const storedPolicies = await getDatabase().routingPolicies.toArray();
    const policies = [...storedPolicies].sort(
      (left, right) => Number(right.isActive) - Number(left.isActive) || right.updatedAt - left.updatedAt,
    );
    const currentSelectedId = get().selectedPolicyId;
    const stillPresent =
      currentSelectedId !== null && policies.some((policy) => policy.id === currentSelectedId);
    const defaultPolicy = policies.find((policy) => policy.isActive) ?? policies[0];

    set({
      policies,
      selectedPolicyId: stillPresent ? currentSelectedId : (defaultPolicy?.id ?? null),
    });
  },

  selectPolicy: (policyId) => {
    const isKnownPolicy = get().policies.some((policy) => policy.id === policyId);
    if (!isKnownPolicy) {
      return;
    }
    set({ selectedPolicyId: policyId });
  },

  setActivePolicy: async (policyId) => {
    const policies = get().policies;
    const target = policies.find((policy) => policy.id === policyId);
    if (target === undefined || (target.isActive && policies.every((policy) => policy.id === policyId || !policy.isActive))) {
      set({ selectedPolicyId: policyId });
      return;
    }

    const updatedAt = Date.now();
    const activated = policies.map((policy): FallbackRoutingPolicy => {
      if (policy.id === policyId) {
        return { ...policy, isActive: true, updatedAt };
      }
      return policy.isActive ? { ...policy, isActive: false } : policy;
    });

    const touched = activated.filter(
      (policy) => policy.id === policyId || policies.some((previous) => previous.id === policy.id && previous.isActive),
    );

    if (touched.length > 0) {
      await getDatabase().routingPolicies.bulkPut(
        touched.map((policy) => ({ ...policy, nodes: [...policy.nodes] })),
      );
    }

    set({ policies: activated, selectedPolicyId: policyId });
  },

  reorderFallbackNodes: async (policyId, orderedNodeIds) => {
    const current = get().policies.find((policy) => policy.id === policyId);
    if (current === undefined) {
      return;
    }

    const nodesById = new Map(current.nodes.map((node) => [node.id, node] as const));
    const reordered: FallbackRouteNode[] = [];

    orderedNodeIds.forEach((nodeId) => {
      const node = nodesById.get(nodeId);
      if (node !== undefined && !reordered.includes(node)) {
        reordered.push(node);
      }
    });

    current.nodes.forEach((node) => {
      if (!reordered.includes(node)) {
        reordered.push(node);
      }
    });

    const reindexed: readonly FallbackRouteNode[] = reordered.map((node, index) => ({
      ...node,
      role: roleForIndex(index),
    }));

    const updated: FallbackRoutingPolicy = {
      ...current,
      nodes: reindexed,
      updatedAt: Date.now(),
    };

    await persistPolicy(updated);
    set((state) => ({ policies: replacePolicy(state.policies, updated) }));
  },

  updateNodeTimeout: async (policyId, nodeId, timeoutMs) => {
    const boundedTimeout = Math.min(
      MAX_TIMEOUT_MS,
      Math.max(MIN_TIMEOUT_MS, Math.round(timeoutMs)),
    );

    const updated = withPolicy(get().policies, policyId, (policy) => {
      if (!policy.nodes.some((node) => node.id === nodeId)) {
        return null;
      }
      return policy.nodes.map((node) =>
        node.id === nodeId ? { ...node, timeoutMs: boundedTimeout } : node,
      );
    });

    if (updated === null) {
      return;
    }

    await persistPolicy(updated);
    set((state) => ({ policies: replacePolicy(state.policies, updated) }));
  },

  toggleTriggerCondition: async (policyId, rule) => {
    const current = get().policies.find((policy) => policy.id === policyId);
    if (current === undefined) {
      return;
    }

    const existingIndex = current.triggers.findIndex(
      (trigger) => trigger.condition === rule.condition,
    );

    const triggers: readonly RoutingTriggerRule[] =
      existingIndex >= 0
        ? current.triggers.filter((trigger) => trigger.condition !== rule.condition)
        : [...current.triggers, rule];

    const updated: FallbackRoutingPolicy = {
      ...current,
      triggers,
      updatedAt: Date.now(),
    };

    await persistPolicy(updated);
    set((state) => ({ policies: replacePolicy(state.policies, updated) }));
  },

  updateTriggerThreshold: async (policyId, condition, thresholdValue) => {
    const current = get().policies.find((policy) => policy.id === policyId);
    if (current === undefined) {
      return;
    }

    if (!current.triggers.some((trigger) => trigger.condition === condition)) {
      return;
    }

    const boundedThreshold = Math.min(
      MAX_THRESHOLD,
      Math.max(MIN_THRESHOLD, Math.round(thresholdValue)),
    );

    const triggers: readonly RoutingTriggerRule[] = current.triggers.map((trigger) =>
      trigger.condition === condition
        ? { ...trigger, thresholdValue: boundedThreshold }
        : trigger,
    );

    const updated: FallbackRoutingPolicy = {
      ...current,
      triggers,
      updatedAt: Date.now(),
    };

    await persistPolicy(updated);
    set((state) => ({ policies: replacePolicy(state.policies, updated) }));
  },

  recordFailoverEvent: (fromModel, toModel, reason) => {
    set({
      lastFailoverEvent: {
        timestamp: Date.now(),
        fromModel,
        toModel,
        reason,
      },
    });
  },
}));
