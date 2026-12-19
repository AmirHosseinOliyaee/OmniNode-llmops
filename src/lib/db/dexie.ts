'use client';

import Dexie, { type EntityTable } from 'dexie';

import type { ApiKeyCredential, LLMModelSpec, TokenBurnPoint } from '@/types/fleet';
import type { FallbackRoutingPolicy } from '@/types/routing';
import type { AgentExecutionTrace } from '@/types/traces';

/** IndexedDB database name; bump the suffix on any breaking schema change. */
export const DATABASE_NAME = 'OmniNodeLLMOpsDB_v1';

/**
 * Local-first persistence layer for the OmniNode command center.
 *
 * Every table is indexed for the query patterns used by the telemetry stores:
 * burn metrics are read in timestamp order, traces are sorted by start time,
 * and policies/keys are filtered by status.
 */
export class OmniNodeDatabase extends Dexie {
  models!: EntityTable<LLMModelSpec, 'id'>;
  apiKeys!: EntityTable<ApiKeyCredential, 'id'>;
  burnMetrics!: EntityTable<TokenBurnPoint, 'timestamp'>;
  traces!: EntityTable<AgentExecutionTrace, 'id'>;
  routingPolicies!: EntityTable<FallbackRoutingPolicy, 'id'>;

  constructor() {
    super(DATABASE_NAME);
    this.version(1).stores({
      models: 'id, providerId, vendor',
      apiKeys: 'id, providerId, status',
      burnMetrics: 'timestamp, providerVendor, modelId',
      traces: 'id, startedAt, overallStatus, rootAgentName',
      routingPolicies: 'id, isActive, updatedAt',
    });
  }
}

let databaseInstance: OmniNodeDatabase | null = null;

/** True when the current runtime can open IndexedDB (i.e. a browser window). */
export function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

/**
 * Returns the process-wide database instance, creating it on first use.
 *
 * Dexie touches `indexedDB` during construction and opening, so nothing is
 * instantiated at module evaluation time: importing this module during server
 * rendering is safe.
 */
export function getDatabase(): OmniNodeDatabase {
  if (!isIndexedDbAvailable()) {
    throw new Error(
      'IndexedDB is unavailable in this runtime. OmniNode persistence requires a browser environment.',
    );
  }

  if (databaseInstance === null) {
    databaseInstance = new OmniNodeDatabase();
  }

  return databaseInstance;
}

/**
 * Lazy proxy that resolves every property against the browser-only singleton.
 *
 * Modules can `import { db }` without triggering IndexedDB access until an
 * actual table operation runs inside a client component or effect.
 */
export const db: OmniNodeDatabase = new Proxy({} as OmniNodeDatabase, {
  get(_target, property: string | symbol): unknown {
    const instance = getDatabase();
    const value: unknown = Reflect.get(instance, property, instance);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
  set(_target, property: string | symbol, value: unknown): boolean {
    return Reflect.set(getDatabase(), property, value);
  },
  has(_target, property: string | symbol): boolean {
    return Reflect.has(getDatabase(), property);
  },
  ownKeys(): ArrayLike<string | symbol> {
    return Reflect.ownKeys(getDatabase());
  },
  getOwnPropertyDescriptor(
    _target,
    property: string | symbol,
  ): PropertyDescriptor | undefined {
    return Reflect.getOwnPropertyDescriptor(getDatabase(), property);
  },
});
