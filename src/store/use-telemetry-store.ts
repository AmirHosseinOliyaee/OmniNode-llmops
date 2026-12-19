'use client';

import { create } from 'zustand';

import { getDatabase } from '@/lib/db/dexie';
import { ensureSeededDatabase, seedDatabase } from '@/lib/db/seed';
import type { TimeWindow } from '@/types/common';
import type { TokenBurnPoint } from '@/types/telemetry';
import { useFleetStore } from './use-fleet-store';
import { useRoutingStore } from './use-routing-store';
import { useTraceStore } from './use-trace-store';

/** Maximum number of burn samples kept in memory (24h of one-minute ticks). */
export const MAX_BURN_SERIES_POINTS = 1_440;

/** Samples read back from IndexedDB on hydration; enough for a 12h chart. */
const HYDRATION_READ_LIMIT = 720;

const MINUTES_PER_DAY = 1_440;
const DAYS_PER_MONTH = 30;

export interface TelemetryStoreState {
  readonly isHydrated: boolean;
  readonly isSimulationRunning: boolean;
  readonly simulationSpeedMs: 1000 | 2500 | 5000;
  readonly selectedWindow: TimeWindow;
  readonly burnSeries: readonly TokenBurnPoint[];
  readonly activeRpmTotal: number;
  readonly activeTpmTotal: number;
  readonly projectedMonthlyCostUsd: number;

  readonly hydrateFromDb: () => Promise<void>;
  readonly toggleSimulation: () => void;
  readonly setSimulationSpeed: (speedMs: 1000 | 2500 | 5000) => void;
  readonly setTimeWindow: (window: TimeWindow) => void;
  readonly appendBurnTick: (point: TokenBurnPoint) => Promise<void>;
  readonly resetDatabaseToSeed: () => Promise<void>;
}

/** Projects a trailing burn series to a 30-day month at the current velocity. */
const projectMonthlyCost = (points: readonly TokenBurnPoint[]): number => {
  if (points.length === 0) {
    return 0;
  }

  const totalCost = points.reduce((sum, point) => sum + point.costUsd, 0);
  const elapsedMinutes = Math.max(points.length - 1, 1);
  const costPerMinute = totalCost / elapsedMinutes;

  return Math.round(costPerMinute * MINUTES_PER_DAY * DAYS_PER_MONTH * 100) / 100;
};

const sumActiveQuota = (
  keys: readonly { status: string; rpmCurrent: number; tpmCurrent: number }[],
): { rpm: number; tpm: number } =>
  keys.reduce(
    (totals, key) =>
      key.status === 'CIRCUIT_OPEN'
        ? totals
        : { rpm: totals.rpm + key.rpmCurrent, tpm: totals.tpm + key.tpmCurrent },
    { rpm: 0, tpm: 0 },
  );

let hydrationPromise: Promise<void> | null = null;
let resetPromise: Promise<void> | null = null;

export const useTelemetryStore = create<TelemetryStoreState>()((set, get) => ({
  isHydrated: false,
  isSimulationRunning: true,
  simulationSpeedMs: 1_000,
  selectedWindow: '1h',
  burnSeries: [],
  activeRpmTotal: 0,
  activeTpmTotal: 0,
  projectedMonthlyCostUsd: 0,

  hydrateFromDb: () => {
    if (hydrationPromise !== null) {
      return hydrationPromise;
    }

    hydrationPromise = (async () => {
      await ensureSeededDatabase();
      const database = getDatabase();
      const [storedPoints, apiKeys] = await Promise.all([
        database.burnMetrics.orderBy('timestamp').toArray(),
        database.apiKeys.toArray(),
      ]);

      const burnSeries = storedPoints.slice(-HYDRATION_READ_LIMIT);
      const totals = sumActiveQuota(apiKeys);

      set({
        isHydrated: true,
        burnSeries,
        activeRpmTotal: totals.rpm,
        activeTpmTotal: totals.tpm,
        projectedMonthlyCostUsd: projectMonthlyCost(burnSeries),
      });
    })().finally(() => {
      hydrationPromise = null;
    });

    return hydrationPromise;
  },

  toggleSimulation: () => {
    set((state) => ({ isSimulationRunning: !state.isSimulationRunning }));
  },

  setSimulationSpeed: (speedMs) => {
    set({ simulationSpeedMs: speedMs });
  },

  setTimeWindow: (window) => {
    set({ selectedWindow: window });
  },

  appendBurnTick: async (point) => {
    const burnSeries = [...get().burnSeries, point].slice(-MAX_BURN_SERIES_POINTS);
    const totals = sumActiveQuota(useFleetStore.getState().apiKeys);

    set({
      burnSeries,
      activeRpmTotal: totals.rpm,
      activeTpmTotal: totals.tpm,
      projectedMonthlyCostUsd: projectMonthlyCost(burnSeries),
    });

    await getDatabase().burnMetrics.put({ ...point });
  },

  resetDatabaseToSeed: () => {
    if (resetPromise !== null) {
      return resetPromise;
    }

    resetPromise = (async () => {
      await seedDatabase(true);

      set({
        isHydrated: false,
        burnSeries: [],
        activeRpmTotal: 0,
        activeTpmTotal: 0,
        projectedMonthlyCostUsd: 0,
      });

      await Promise.all([
        get().hydrateFromDb(),
        useFleetStore.getState().loadFleetData(),
        useTraceStore.getState().loadTraces(),
        useRoutingStore.getState().loadPolicies(),
      ]);
    })().finally(() => {
      resetPromise = null;
    });

    return resetPromise;
  },
}));
