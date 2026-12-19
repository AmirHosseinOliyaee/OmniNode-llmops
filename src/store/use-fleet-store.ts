'use client';

import { create } from 'zustand';

import { getDatabase } from '@/lib/db/dexie';
import { ensureSeededDatabase, generateInitialLatencyHeatmap, vendorForProviderId } from '@/lib/db/seed';
import { toApiKeyId } from '@/types/common';
import type { ApiKeyId, ProviderId } from '@/types/common';
import type {
  ApiKeyCredential,
  LatencyHeatmapCell,
  LLMModelSpec,
  ProviderVendor,
} from '@/types/fleet';

/** Payload accepted by {@link FleetStoreState.provisionApiKey}. */
export interface ProvisionApiKeyInput {
  readonly providerId: ProviderId;
  readonly label: string;
  readonly rpmLimit: number;
  readonly tpmLimit: number;
  readonly monthlyBudgetCapUsd: number;
}

export interface FleetStoreState {
  readonly models: readonly LLMModelSpec[];
  readonly apiKeys: readonly ApiKeyCredential[];
  readonly latencyHeatmap: readonly LatencyHeatmapCell[];
  readonly chaosOutageVendors: ReadonlySet<ProviderVendor>;

  readonly loadFleetData: () => Promise<void>;
  readonly provisionApiKey: (input: ProvisionApiKeyInput) => Promise<ApiKeyCredential>;
  readonly rotateApiKey: (keyId: ApiKeyId) => Promise<void>;
  readonly updateKeyQuota: (
    keyId: ApiKeyId,
    newRpmLimit: number,
    newBudgetCap: number,
  ) => Promise<void>;
  readonly revokeApiKey: (keyId: ApiKeyId) => Promise<void>;
  readonly toggleVendorChaosOutage: (vendor: ProviderVendor) => void;
}

const MASKED_KEY_PREFIX: Readonly<Record<ProviderVendor, string>> = {
  deepseek: 'sk-ds',
  openai: 'sk-proj',
  anthropic: 'sk-ant',
  google: 'AIza',
  groq: 'gsk',
};

const HEX_ALPHABET = '0123456789abcdef';

const randomHex = (length: number): string => {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (byte) => HEX_ALPHABET[byte % 16] ?? '0').join('');
};

const createMaskedKey = (vendor: ProviderVendor): string =>
  `${MASKED_KEY_PREFIX[vendor]}-${randomHex(8)}...${randomHex(4)}`;

/** Normalises a human label into a stable, URL-safe credential slug. */
const slugifyLabel = (label: string): string => {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  return slug.length > 0 ? slug : 'credential';
};

const persistApiKeys = async (keys: readonly ApiKeyCredential[]): Promise<void> => {
  if (keys.length === 0) {
    return;
  }
  await getDatabase().apiKeys.bulkPut(keys.map((key) => ({ ...key })));
};

const replaceKey = (
  keys: readonly ApiKeyCredential[],
  nextKey: ApiKeyCredential,
): readonly ApiKeyCredential[] => keys.map((key) => (key.id === nextKey.id ? nextKey : key));

export const useFleetStore = create<FleetStoreState>()((set, get) => ({
  models: [],
  apiKeys: [],
  latencyHeatmap: [],
  chaosOutageVendors: new Set<ProviderVendor>(),

  loadFleetData: async () => {
    await ensureSeededDatabase();
    const database = getDatabase();
    const [models, apiKeys] = await Promise.all([
      database.models.toArray(),
      database.apiKeys.toArray(),
    ]);

    set({
      models,
      apiKeys,
      latencyHeatmap: generateInitialLatencyHeatmap(),
    });
  },

  provisionApiKey: async (input) => {
    const vendor = vendorForProviderId(input.providerId);
    const isVendorDown = get().chaosOutageVendors.has(vendor);
    const createdAt = Date.now();

    const credential: ApiKeyCredential = {
      id: toApiKeyId(`key-${vendor}-${slugifyLabel(input.label)}-${createdAt.toString(36)}${randomHex(4)}`),
      providerId: input.providerId,
      label: input.label.trim(),
      maskedKey: createMaskedKey(vendor),
      status: isVendorDown ? 'CIRCUIT_OPEN' : 'NOMINAL',
      rpmCurrent: 0,
      rpmLimit: Math.max(1, Math.round(input.rpmLimit)),
      tpmCurrent: 0,
      tpmLimit: Math.max(1, Math.round(input.tpmLimit)),
      monthlySpendUsd: 0,
      monthlyBudgetCapUsd: Math.max(0, Math.round(input.monthlyBudgetCapUsd * 100) / 100),
      lastUsedAt: createdAt,
    };

    await getDatabase().apiKeys.put({ ...credential });
    set((state) => ({ apiKeys: [credential, ...state.apiKeys] }));

    return credential;
  },

  rotateApiKey: async (keyId) => {
    const current = get().apiKeys.find((key) => key.id === keyId);
    if (current === undefined) {
      return;
    }

    const vendor = vendorForProviderId(current.providerId);
    const isVendorDown = get().chaosOutageVendors.has(vendor);

    const rotated: ApiKeyCredential = {
      ...current,
      maskedKey: createMaskedKey(vendor),
      status: isVendorDown ? 'CIRCUIT_OPEN' : 'NOMINAL',
      rpmCurrent: isVendorDown ? 0 : current.rpmCurrent,
      lastUsedAt: Date.now(),
    };

    await persistApiKeys([rotated]);
    set((state) => ({ apiKeys: replaceKey(state.apiKeys, rotated) }));
  },

  updateKeyQuota: async (keyId, newRpmLimit, newBudgetCap) => {
    const current = get().apiKeys.find((key) => key.id === keyId);
    if (current === undefined) {
      return;
    }

    const rpmLimit = Math.max(1, Math.round(newRpmLimit));
    const budgetCap = Math.max(0, Math.round(newBudgetCap * 100) / 100);

    const updated: ApiKeyCredential = {
      ...current,
      rpmLimit,
      monthlyBudgetCapUsd: budgetCap,
      rpmCurrent: Math.min(current.rpmCurrent, rpmLimit),
      status:
        current.status === 'CIRCUIT_OPEN'
          ? 'CIRCUIT_OPEN'
          : current.rpmCurrent > rpmLimit * 0.9
            ? 'THROTTLED'
            : 'NOMINAL',
    };

    await persistApiKeys([updated]);
    set((state) => ({ apiKeys: replaceKey(state.apiKeys, updated) }));
  },

  revokeApiKey: async (keyId) => {
    const current = get().apiKeys.find((key) => key.id === keyId);
    if (current === undefined) {
      return;
    }

    const revoked: ApiKeyCredential = {
      ...current,
      status: 'CIRCUIT_OPEN',
      rpmCurrent: 0,
      lastUsedAt: Date.now(),
    };

    await persistApiKeys([revoked]);
    set((state) => ({ apiKeys: replaceKey(state.apiKeys, revoked) }));
  },

  toggleVendorChaosOutage: (vendor) => {
    const isOutageActive = !get().chaosOutageVendors.has(vendor);
    const nextOutageVendors = new Set(get().chaosOutageVendors);

    if (isOutageActive) {
      nextOutageVendors.add(vendor);
    } else {
      nextOutageVendors.delete(vendor);
    }

    const affectedKeys: readonly ApiKeyCredential[] = get().apiKeys.map(
      (key): ApiKeyCredential =>
        vendorForProviderId(key.providerId) === vendor
          ? {
              ...key,
              status: isOutageActive ? 'CIRCUIT_OPEN' : 'NOMINAL',
              rpmCurrent: isOutageActive ? 0 : Math.round(key.rpmLimit * 0.42),
            }
          : key,
    );

    set({ chaosOutageVendors: nextOutageVendors, apiKeys: affectedKeys });

    void persistApiKeys(
      affectedKeys.filter((key) => vendorForProviderId(key.providerId) === vendor),
    ).catch((error: unknown) => {
      console.error('[omninode] failed to persist chaos outage state', error);
    });
  },
}));
