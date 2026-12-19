'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { KeyRound, Plus, Server } from 'lucide-react';

import { LatencyHeatmap } from '@/components/fleet/latency-heatmap';
import { KeyRotationModal } from '@/components/fleet/key-rotation-modal';
import type { KeyRotationMode } from '@/components/fleet/key-rotation-modal';
import { ProviderFleetTable } from '@/components/fleet/provider-fleet-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { vendorForProviderId } from '@/lib/db/seed';
import { cn } from '@/lib/utils/cn';
import {
  utilizationInkTone,
  utilizationPct,
  utilizationTone,
  VENDOR_LABEL,
  VENDOR_ORDER,
} from '@/lib/utils/fleet-display';
import { formatCompactNumber, formatCurrency } from '@/lib/utils/formatters';
import { useFleetStore } from '@/store/use-fleet-store';
import { useTelemetryStore } from '@/store/use-telemetry-store';
import type { ApiKeyCredential } from '@/types/fleet';

interface FleetDialog {
  readonly mode: KeyRotationMode;
  readonly key: ApiKeyCredential | null;
}

interface MetricCellProps {
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
  readonly subtitle: string;
  readonly footer: ReactNode;
}

/** Editorial KPI cell matching the command center metric band. */
function MetricCell({ label, value, unit, subtitle, footer }: MetricCellProps) {
  return (
    <div className="flex min-w-0 flex-col bg-surface p-4">
      <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">{label}</p>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="font-mono text-2xl font-semibold leading-none tabular-nums tracking-[-0.02em] text-ink">
          {value}
        </span>
        {unit === undefined ? null : (
          <span className="font-mono text-xs uppercase tracking-[0.08em] text-ink-muted">
            {unit}
          </span>
        )}
      </div>
      <p className="mt-1.5 truncate text-xs tabular-nums text-ink-secondary">{subtitle}</p>
      <div className="mt-3.5 flex min-h-[22px] items-center justify-between gap-2 border-t border-hairline pt-2.5">
        {footer}
      </div>
    </div>
  );
}

function FleetSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading provider fleet">
      <div className="h-7 w-56 rounded bg-surface-subtle" />
      <div className="grid gap-px overflow-hidden rounded-lg border border-hairline bg-hairline sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="h-[132px] bg-surface" />
        ))}
      </div>
      <div className="h-[420px] rounded-lg border border-hairline bg-surface" />
      <div className="h-[360px] rounded-lg border border-hairline bg-surface" />
    </div>
  );
}

/**
 * Route 3: provider fleet vault. Credential grid with live quota saturation,
 * provisioning/manage modal, and the 24-hour latency matrix.
 */
export default function FleetPage() {
  const isHydrated = useTelemetryStore((state) => state.isHydrated);
  const apiKeys = useFleetStore((state) => state.apiKeys);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);
  const [dialog, setDialog] = useState<FleetDialog | null>(null);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([
      useTelemetryStore.getState().hydrateFromDb(),
      useFleetStore.getState().loadFleetData(),
    ]).catch((error: unknown) => {
      if (!cancelled) {
        console.error('[omninode] failed to load fleet data', error);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const summary = useMemo(() => {
    const activeKeys = apiKeys.filter((key) => key.status !== 'CIRCUIT_OPEN');
    const rpmUsed = activeKeys.reduce((sum, key) => sum + key.rpmCurrent, 0);
    const rpmCommitted = activeKeys.reduce((sum, key) => sum + key.rpmLimit, 0);
    const spend = apiKeys.reduce((sum, key) => sum + key.monthlySpendUsd, 0);
    const budget = apiKeys.reduce((sum, key) => sum + key.monthlyBudgetCapUsd, 0);

    const vendorsWithKeys = VENDOR_ORDER.filter((vendor) =>
      apiKeys.some((key) => vendorForProviderId(key.providerId) === vendor),
    );
    const healthyVendors = vendorsWithKeys.filter((vendor) => {
      const vendorKeys = apiKeys.filter(
        (key) => vendorForProviderId(key.providerId) === vendor,
      );
      return (
        !chaosOutageVendors.has(vendor) &&
        vendorKeys.every((key) => key.status === 'NOMINAL')
      );
    });

    return {
      activeKeyCount: activeKeys.length,
      revokedKeyCount: apiKeys.length - activeKeys.length,
      rpmUsed,
      rpmCommitted,
      rpmHeadroom: Math.max(0, rpmCommitted - rpmUsed),
      rpmUtilizationPct: utilizationPct(rpmUsed, rpmCommitted),
      spend,
      budget,
      budgetUtilizationPct: utilizationPct(spend, budget),
      healthyVendors,
      vendorsWithKeys,
      nominalKeyCount: apiKeys.filter((key) => key.status === 'NOMINAL').length,
    };
  }, [apiKeys, chaosOutageVendors]);

  const openProvision = (): void => {
    setDialog({ mode: 'provision', key: null });
  };

  const openManage = (key: ApiKeyCredential): void => {
    setDialog({ mode: 'manage', key });
  };

  if (!isHydrated) {
    return <FleetSkeleton />;
  }

  const outageVendors = VENDOR_ORDER.filter((vendor) => chaosOutageVendors.has(vendor));

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
            Infrastructure
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-semibold leading-tight tracking-[-0.02em] text-ink">
              Provider Fleet
            </h1>
            <Badge variant="neutral" mono>
              {apiKeys.length} keys
            </Badge>
            {outageVendors.length > 0 ? (
              <Badge variant="circuit_open" dot>
                {outageVendors.map((vendor) => VENDOR_LABEL[vendor]).join(', ')} outage
              </Badge>
            ) : (
              <Badge variant="nominal" dot>
                All providers reachable
              </Badge>
            )}
          </div>
          <p className="mt-1.5 text-xs text-ink-secondary">
            API credentials, quota ceilings and 24-hour latency across{' '}
            {summary.vendorsWithKeys.length || VENDOR_ORDER.length} vendors.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="md"
            leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
            onClick={openProvision}
          >
            Provision API Key
          </Button>
        </div>
      </header>

      <section
        aria-label="Fleet KPIs"
        className="grid gap-px overflow-hidden rounded-lg border border-hairline bg-hairline sm:grid-cols-2 xl:grid-cols-4"
      >
        <MetricCell
          label="Total active keys"
          value={String(summary.activeKeyCount)}
          subtitle={`${apiKeys.length} provisioned · ${summary.revokedKeyCount} revoked`}
          footer={
            <>
              <Badge variant={summary.revokedKeyCount > 0 ? 'degraded' : 'nominal'} dot>
                {summary.revokedKeyCount > 0 ? 'Attention needed' : 'Vault healthy'}
              </Badge>
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                {summary.vendorsWithKeys.length} vendors
              </span>
            </>
          }
        />

        <MetricCell
          label="Aggregate RPM headroom"
          value={formatCompactNumber(summary.rpmHeadroom)}
          unit="RPM"
          subtitle={`${formatCompactNumber(summary.rpmUsed)} of ${formatCompactNumber(
            summary.rpmCommitted,
          )} RPM committed`}
          footer={
            <div className="flex w-full flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>utilization</span>
                <span
                  className={cn(
                    'font-mono tabular-nums',
                    utilizationInkTone(summary.rpmUtilizationPct),
                  )}
                >
                  {summary.rpmUtilizationPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-300 ease-out',
                    utilizationTone(summary.rpmUtilizationPct),
                  )}
                  style={{ width: `${summary.rpmUtilizationPct}%` }}
                />
              </div>
            </div>
          }
        />

        <MetricCell
          label="Monthly spend vs cap"
          value={formatCurrency(summary.spend)}
          subtitle={`of ${formatCurrency(summary.budget)} total budget cap`}
          footer={
            <div className="flex w-full flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>budget consumed</span>
                <span
                  className={cn(
                    'font-mono tabular-nums',
                    utilizationInkTone(summary.budgetUtilizationPct),
                  )}
                >
                  {summary.budgetUtilizationPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-300 ease-out',
                    utilizationTone(summary.budgetUtilizationPct),
                  )}
                  style={{ width: `${summary.budgetUtilizationPct}%` }}
                />
              </div>
            </div>
          }
        />

        <MetricCell
          label="Healthy providers"
          value={`${summary.healthyVendors.length}/${VENDOR_ORDER.length}`}
          subtitle={`${summary.nominalKeyCount} of ${apiKeys.length} keys nominal`}
          footer={
            <>
              <span className="flex items-center gap-1.5 text-xs text-ink-muted">
                <Server className="size-3 shrink-0 text-ink-muted" aria-hidden="true" />
                <span className="truncate">
                  {outageVendors.length === 0
                    ? 'No injected outages'
                    : `${outageVendors.length} vendor${outageVendors.length === 1 ? '' : 's'} degraded`}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 font-mono text-xs tabular-nums text-ink-muted">
                <KeyRound className="size-3" aria-hidden="true" />
                {summary.activeKeyCount}
              </span>
            </>
          }
        />
      </section>

      <ProviderFleetTable onProvisionRequest={openProvision} onManageRequest={openManage} />

      <LatencyHeatmap />

      {dialog === null ? null : (
        <KeyRotationModal
          key={dialog.mode === 'manage' ? `manage-${dialog.key?.id ?? 'none'}` : 'provision'}
          mode={dialog.mode}
          targetKey={dialog.key}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
