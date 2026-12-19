import { describe, expect, it } from 'vitest';

import {
  orderedNodes,
  resolveServingNode,
  ROLE_LABEL,
  ROLE_ORDER,
  vendorChainPosition,
} from '@/lib/utils/routing-display';
import { toModelId, toPolicyId, toProviderId } from '@/types/common';
import type { LLMModelSpec, ProviderVendor } from '@/types/fleet';
import type { FallbackRouteNode, FallbackRouteRole, FallbackRoutingPolicy } from '@/types/routing';

const makeModel = (id: string, vendor: ProviderVendor): LLMModelSpec => ({
  id: toModelId(id),
  providerId: toProviderId(`provider-${vendor}`),
  vendor,
  displayName: id,
  inputCostPerMillion: 1,
  outputCostPerMillion: 2,
  maxContextTokens: 128_000,
  defaultRpmLimit: 100,
  defaultTpmLimit: 1_000,
});

const OPENAI_MODEL = makeModel('gpt-4o', 'openai');
const DEEPSEEK_MODEL = makeModel('deepseek-v4.1-flash', 'deepseek');
const GROQ_MODEL = makeModel('llama-3.3-70b-groq', 'groq');

const MODELS: readonly LLMModelSpec[] = [OPENAI_MODEL, DEEPSEEK_MODEL, GROQ_MODEL];

const makeNode = (
  id: string,
  role: FallbackRouteRole,
  modelId: LLMModelSpec['id'],
): FallbackRouteNode => ({
  id,
  role,
  modelId,
  weightPct: role === 'PRIMARY' ? 100 : 0,
  maxRetries: role === 'TERTIARY_EMERGENCY' ? 0 : 1,
  timeoutMs: 1_800,
});

// Deliberately unordered to prove resolution always follows chain role order.
const NODES: readonly FallbackRouteNode[] = [
  makeNode('node-tertiary', 'TERTIARY_EMERGENCY', GROQ_MODEL.id),
  makeNode('node-primary', 'PRIMARY', OPENAI_MODEL.id),
  makeNode('node-secondary', 'SECONDARY_FALLBACK', DEEPSEEK_MODEL.id),
];

describe('role assignment and node ordering', () => {
  it('orders roles primary, secondary, tertiary', () => {
    expect(ROLE_ORDER).toEqual({
      PRIMARY: 0,
      SECONDARY_FALLBACK: 1,
      TERTIARY_EMERGENCY: 2,
    });
    expect(ROLE_LABEL).toEqual({
      PRIMARY: 'Primary',
      SECONDARY_FALLBACK: 'Secondary',
      TERTIARY_EMERGENCY: 'Tertiary',
    });
  });

  it('orders nodes by chain position without mutating the input', () => {
    const before = NODES.map((node) => node.id);
    const ordered = orderedNodes(NODES);
    expect(ordered.map((node) => node.role)).toEqual([
      'PRIMARY',
      'SECONDARY_FALLBACK',
      'TERTIARY_EMERGENCY',
    ]);
    expect(ordered.map((node) => node.id)).toEqual([
      'node-primary',
      'node-secondary',
      'node-tertiary',
    ]);
    expect(NODES.map((node) => node.id)).toEqual(before);
  });
});

describe('resolveServingNode', () => {
  it('serves the primary node when no outage is active', () => {
    const serving = resolveServingNode(NODES, MODELS, new Set<ProviderVendor>());
    expect(serving?.id).toBe('node-primary');
    expect(serving?.role).toBe('PRIMARY');
  });

  it('keeps the primary when a non-primary vendor is faulted', () => {
    const serving = resolveServingNode(NODES, MODELS, new Set<ProviderVendor>(['deepseek']));
    expect(serving?.id).toBe('node-primary');
  });

  it('serves the first healthy fallback during a single-provider outage', () => {
    const serving = resolveServingNode(NODES, MODELS, new Set<ProviderVendor>(['openai']));
    expect(serving?.id).toBe('node-secondary');
    expect(serving?.role).toBe('SECONDARY_FALLBACK');
  });

  it('escalates to the tertiary node during a multi-provider outage', () => {
    const serving = resolveServingNode(
      NODES,
      MODELS,
      new Set<ProviderVendor>(['openai', 'deepseek']),
    );
    expect(serving?.id).toBe('node-tertiary');
    expect(serving?.role).toBe('TERTIARY_EMERGENCY');
  });

  it('returns null when every provider is down', () => {
    const serving = resolveServingNode(
      NODES,
      MODELS,
      new Set<ProviderVendor>(['openai', 'deepseek', 'groq']),
    );
    expect(serving).toBeNull();
  });

  it('skips nodes whose model is missing from the catalog', () => {
    const missingModel = makeNode('node-orphan', 'PRIMARY', toModelId('missing-model'));
    const nodes = [
      missingModel,
      ...NODES.filter((node) => node.role !== 'PRIMARY'),
    ];
    const serving = resolveServingNode(nodes, MODELS, new Set<ProviderVendor>());
    expect(serving?.id).toBe('node-secondary');
  });

  it('returns null for an empty chain', () => {
    expect(resolveServingNode([], MODELS, new Set<ProviderVendor>())).toBeNull();
  });
});

describe('vendorChainPosition', () => {
  const policy: FallbackRoutingPolicy = {
    id: toPolicyId('policy-test'),
    name: 'Test Policy',
    isActive: true,
    nodes: NODES,
    triggers: [],
    updatedAt: 0,
  };

  it('reports each vendor chain position and role in order', () => {
    expect(vendorChainPosition(policy, MODELS, 'openai')).toEqual({
      role: 'PRIMARY',
      index: 0,
    });
    expect(vendorChainPosition(policy, MODELS, 'deepseek')).toEqual({
      role: 'SECONDARY_FALLBACK',
      index: 1,
    });
    expect(vendorChainPosition(policy, MODELS, 'groq')).toEqual({
      role: 'TERTIARY_EMERGENCY',
      index: 2,
    });
    expect(vendorChainPosition(policy, MODELS, 'anthropic')).toBeNull();
    expect(vendorChainPosition(undefined, MODELS, 'openai')).toBeNull();
  });
});
