'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, KeyRound, Plus, RefreshCw, Search, ShieldOff, X } from 'lucide-react';

import { Badge, healthStatusToBadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataGrid } from '@/components/ui/data-grid';
import type { DataGridColumn } from '@/components/ui/data-grid';
import { Select } from '@/components/ui/select';
import type { SelectOption } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { vendorForProviderId } from '@/lib/db/seed';
import { cn } from '@/lib/utils/cn';
import {
  HEALTH_STATUS_LABEL,
  HEALTH_STATUS_ORDER,
  VENDOR_LABEL,
  VENDOR_ORDER,
  utilizationInkTone,
  utilizationPct,
  utilizationTone,
} from '@/lib/utils/fleet-display';
import { formatCompactNumber, formatCurrency, formatRelativeTime } from '@/lib/utils/formatters';
import { useFleetStore } from '@/store/use-fleet-store';
import type { HealthStatus } from '@/types/common';
import type { ApiKeyCredential, ProviderVendor } from '@/types/fleet';

/** Sortable fields exposed by the fleet grid. */
export type FleetSortField = 'label' | 'status' | 'rpm' | 'tpm' | 'spend' | 'lastActive';

type VendorFilter = 'ALL' | ProviderVendor;
type StatusFilter = 'ALL' | HealthStatus;

interface FleetKeyRow {
  readonly key: ApiKeyCredential;
  readonly vendor: ProviderVendor;
  /** Effective status, with any injected chaos outage applied. */
  readonly status: HealthStatus;
  readonly rpmUtilizationPct: number;
  readonly tpmUtilizationPct: number;
  readonly budgetUtilizationPct: number;
}

const STATUS_SEVERITY: Readonly<Record<HealthStatus, number>> = {
  CIRCUIT_OPEN: 3,
  THROTTLED: 2,
  DEGRADED: 1,
  NOMINAL: 0,
};

const PAGE_SIZE = 8;

const FEEDBACK_MS = 1_800;

interface SaturationMeterProps {
  readonly percent: number;
}

/** Flat 4px thermal saturation bar; inline width is the only dynamic style. */
function SaturationMeter({ percent }: SaturationMeterProps) {
  return (
    <div className="h-[4px] w-full min-w-[64px] overflow-hidden bg-surface-subtle">
      <div
        className={cn('h-full transition-[width] duration-300 ease-out', utilizationTone(percent))}
        style={{ width: `${percent <= 0 ? 0 : Math.max(percent, 2)}%` }}
      />
    </div>
  );
}

export interface ProviderFleetTableProps {
  readonly onProvisionRequest: () => void;
  readonly onManageRequest: (key: ApiKeyCredential) => void;
}

/**
 * Provider fleet vault: searchable, faceted and sortable credential grid backed
 * by the fleet store. Rotation and revocation are applied straight to Dexie.
 */
export function ProviderFleetTable({
  onProvisionRequest,
  onManageRequest,
}: ProviderFleetTableProps) {
  const apiKeys = useFleetStore((state) => state.apiKeys);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);
  const rotateApiKey = useFleetStore((state) => state.rotateApiKey);
  const revokeApiKey = useFleetStore((state) => state.revokeApiKey);
  const { toast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [vendorFilter, setVendorFilter] = useState<VendorFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [rotatedKeyId, setRotatedKeyId] = useState<string | null>(null);
  const [pendingRevokeId, setPendingRevokeId] = useState<string | null>(null);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);

  const copyTimerRef = useRef<number | null>(null);
  const rotateTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (rotateTimerRef.current !== null) {
        window.clearTimeout(rotateTimerRef.current);
      }
    },
    [],
  );

  const rows = useMemo<readonly FleetKeyRow[]>(
    () =>
      apiKeys.map((key) => {
        const vendor = vendorForProviderId(key.providerId);
        return {
          key,
          vendor,
          status: chaosOutageVendors.has(vendor) ? 'CIRCUIT_OPEN' : key.status,
          rpmUtilizationPct: utilizationPct(key.rpmCurrent, key.rpmLimit),
          tpmUtilizationPct: utilizationPct(key.tpmCurrent, key.tpmLimit),
          budgetUtilizationPct: utilizationPct(key.monthlySpendUsd, key.monthlyBudgetCapUsd),
        };
      }),
    [apiKeys, chaosOutageVendors],
  );

  const filteredRows = useMemo<readonly FleetKeyRow[]>(() => {
    const query = searchQuery.trim().toLowerCase();

    return rows.filter((row) => {
      if (vendorFilter !== 'ALL' && row.vendor !== vendorFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && row.status !== statusFilter) {
        return false;
      }
      if (query.length === 0) {
        return true;
      }
      return (
        row.key.label.toLowerCase().includes(query) ||
        row.key.maskedKey.toLowerCase().includes(query) ||
        row.vendor.includes(query) ||
        VENDOR_LABEL[row.vendor].toLowerCase().includes(query)
      );
    });
  }, [rows, vendorFilter, statusFilter, searchQuery]);

  const vendorCounts = useMemo<Readonly<Record<ProviderVendor, number>>>(() => {
    const counts: Record<ProviderVendor, number> = {
      deepseek: 0,
      openai: 0,
      anthropic: 0,
      google: 0,
      groq: 0,
    };
    rows.forEach((row) => {
      counts[row.vendor] += 1;
    });
    return counts;
  }, [rows]);

  const handleCopy = useCallback((keyId: string, maskedKey: string, label: string) => {
    if (typeof navigator === 'undefined' || navigator.clipboard === undefined) {
      toast({
        title: 'Copy unavailable',
        description: 'Clipboard access is blocked in this browser context.',
        tone: 'degraded',
      });
      return;
    }

    void navigator.clipboard
      .writeText(maskedKey)
      .then(() => {
        setCopiedKeyId(keyId);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedKeyId(null);
          copyTimerRef.current = null;
        }, FEEDBACK_MS);
        toast({
          title: 'Masked key copied',
          description: `${label} · ${maskedKey}`,
          tone: 'neutral',
        });
      })
      .catch((error: unknown) => {
        console.error('[omninode] failed to copy masked key', error);
        toast({
          title: 'Copy failed',
          description: 'The masked key could not be copied to the clipboard.',
          tone: 'critical',
        });
      });
  }, [toast]);

  const handleRotate = useCallback(
    (keyId: ApiKeyCredential['id'], label: string) => {
      if (busyKeyId !== null) {
        return;
      }
      setBusyKeyId(keyId);
      void rotateApiKey(keyId)
        .then(() => {
          setRotatedKeyId(keyId);
          if (rotateTimerRef.current !== null) {
            window.clearTimeout(rotateTimerRef.current);
          }
          rotateTimerRef.current = window.setTimeout(() => {
            setRotatedKeyId(null);
            rotateTimerRef.current = null;
          }, FEEDBACK_MS);
          toast({
            title: 'Secret rotated',
            description: `${label} issued a new masked key preview`,
            tone: 'nominal',
          });
        })
        .catch((error: unknown) => {
          console.error('[omninode] failed to rotate API key', error);
          toast({
            title: 'Rotation failed',
            description: `${label} could not be rotated. Try again.`,
            tone: 'critical',
          });
        })
        .finally(() => {
          setBusyKeyId(null);
        });
    },
    [busyKeyId, rotateApiKey, toast],
  );

  const handleRevoke = useCallback(
    (keyId: ApiKeyCredential['id'], label: string) => {
      if (busyKeyId !== null) {
        return;
      }
      setBusyKeyId(keyId);
      void revokeApiKey(keyId)
        .then(() => {
          setPendingRevokeId(null);
          toast({
            title: 'Credential revoked',
            description: `${label} circuit opened and live RPM zeroed`,
            tone: 'critical',
          });
        })
        .catch((error: unknown) => {
          console.error('[omninode] failed to revoke API key', error);
          toast({
            title: 'Revoke failed',
            description: `${label} could not be revoked. Try again.`,
            tone: 'critical',
          });
        })
        .finally(() => {
          setBusyKeyId(null);
        });
    },
    [busyKeyId, revokeApiKey, toast],
  );

  const statusOptions = useMemo<readonly SelectOption<StatusFilter>[]>(
    () => [
      { value: 'ALL', label: 'All statuses' },
      ...HEALTH_STATUS_ORDER.map((status) => ({
        value: status,
        label: HEALTH_STATUS_LABEL[status],
      })),
    ],
    [],
  );

  const columns = useMemo<readonly DataGridColumn<FleetKeyRow, FleetSortField>[]>(
    () => [
      {
        id: 'credential',
        header: 'Credential',
        sortField: 'label',
        sortValue: (row) => row.key.label,
        cellClassName: 'max-w-[260px]',
        cell: (row) => (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-medium text-ink">{row.key.label}</span>
              <span className="shrink-0 rounded border border-hairline bg-surface-subtle px-1 py-px text-xs font-medium uppercase tracking-[0.06em] text-ink-muted">
                {VENDOR_LABEL[row.vendor]}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-1">
              <span className="truncate font-mono text-xs tabular-nums text-ink-muted">
                {row.key.maskedKey}
              </span>
              <button
                type="button"
                onClick={() => handleCopy(row.key.id, row.key.maskedKey, row.key.label)}
                aria-label={`Copy masked key for ${row.key.label}`}
                className="inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink"
              >
                {copiedKeyId === row.key.id ? (
                  <Check
                    className="omninode-check-pop size-3 text-status-nominal"
                    aria-hidden="true"
                  />
                ) : (
                  <Copy className="size-3" aria-hidden="true" />
                )}
              </button>
              {copiedKeyId === row.key.id ? (
                <span className="text-xs uppercase tracking-[0.06em] text-status-nominal">
                  copied
                </span>
              ) : null}
            </div>
          </div>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        sortField: 'status',
        sortValue: (row) => STATUS_SEVERITY[row.status],
        cell: (row) => (
          <div className="flex flex-col items-start gap-1">
            <Badge variant={healthStatusToBadgeVariant(row.status)} dot>
              {HEALTH_STATUS_LABEL[row.status]}
            </Badge>
            {chaosOutageVendors.has(row.vendor) ? (
              <span className="text-xs uppercase tracking-[0.06em] text-status-critical">
                chaos injected
              </span>
            ) : null}
          </div>
        ),
      },
      {
        id: 'rpm',
        header: 'RPM Utilization',
        sortField: 'rpm',
        sortValue: (row) => row.rpmUtilizationPct,
        align: 'right',
        headerClassName: 'w-[132px]',
        cell: (row) => (
          <div className="flex flex-col items-end gap-1.5">
            <span className="font-mono text-xs tabular-nums">
              <span className={utilizationInkTone(row.rpmUtilizationPct)}>
                {formatCompactNumber(row.key.rpmCurrent)}
              </span>
              <span className="text-ink-muted/80"> / {formatCompactNumber(row.key.rpmLimit)}</span>
            </span>
            <SaturationMeter percent={row.rpmUtilizationPct} />
          </div>
        ),
      },
      {
        id: 'tpm',
        header: 'TPM Utilization',
        sortField: 'tpm',
        sortValue: (row) => row.tpmUtilizationPct,
        align: 'right',
        headerClassName: 'w-[132px]',
        cell: (row) => (
          <div className="flex flex-col items-end gap-1.5">
            <span className="font-mono text-xs tabular-nums">
              <span className={utilizationInkTone(row.tpmUtilizationPct)}>
                {formatCompactNumber(row.key.tpmCurrent)}
              </span>
              <span className="text-ink-muted/80"> / {formatCompactNumber(row.key.tpmLimit)}</span>
            </span>
            <SaturationMeter percent={row.tpmUtilizationPct} />
          </div>
        ),
      },
      {
        id: 'spend',
        header: 'Spend / Cap',
        sortField: 'spend',
        sortValue: (row) => row.key.monthlySpendUsd,
        align: 'right',
        headerClassName: 'w-[150px]',
        cell: (row) => (
          <div className="flex flex-col items-end gap-0.5">
            <span className="font-mono text-xs tabular-nums text-ink">
              {formatCurrency(row.key.monthlySpendUsd)}
            </span>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              of {formatCurrency(row.key.monthlyBudgetCapUsd)}
            </span>
            <span
              className={cn(
                'font-mono text-xs tabular-nums',
                utilizationInkTone(row.budgetUtilizationPct),
              )}
            >
              {row.budgetUtilizationPct.toFixed(1)}%
            </span>
          </div>
        ),
      },
      {
        id: 'lastActive',
        header: 'Last Active',
        sortField: 'lastActive',
        sortValue: (row) => row.key.lastUsedAt,
        align: 'right',
        headerClassName: 'w-[96px]',
        cell: (row) => (
          <span className="font-mono text-xs tabular-nums text-ink-secondary">
            {formatRelativeTime(row.key.lastUsedAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        align: 'right',
        headerClassName: 'w-[214px]',
        cell: (row) => (
          <div className="flex items-center justify-end gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onManageRequest(row.key)}
              leadingIcon={<KeyRound className="size-3" aria-hidden="true" />}
            >
              Manage
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleRotate(row.key.id, row.key.label)}
              disabled={busyKeyId === row.key.id}
              title={rotatedKeyId === row.key.id ? 'Secret rotated' : 'Rotate secret'}
              aria-label={`Rotate secret for ${row.key.label}`}
              className={cn(rotatedKeyId === row.key.id && 'text-status-nominal')}
            >
              {rotatedKeyId === row.key.id ? (
                <Check className="omninode-check-pop size-3" aria-hidden="true" />
              ) : (
                <RefreshCw
                  className={cn('size-3', busyKeyId === row.key.id && 'animate-spin')}
                  aria-hidden="true"
                />
              )}
              {rotatedKeyId === row.key.id ? 'Rotated' : null}
            </Button>

            {row.status === 'CIRCUIT_OPEN' ? (
              <Button
                size="sm"
                variant="ghost"
                disabled
                leadingIcon={<ShieldOff className="size-3" aria-hidden="true" />}
              >
                Revoked
              </Button>
            ) : pendingRevokeId === row.key.id ? (
              <>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => handleRevoke(row.key.id, row.key.label)}
                  disabled={busyKeyId === row.key.id}
                  title="Confirm emergency revocation"
                >
                  {busyKeyId === row.key.id ? 'Revoking…' : 'Confirm'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setPendingRevokeId(null)}
                  disabled={busyKeyId === row.key.id}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPendingRevokeId(row.key.id)}
                title={`Revoke ${row.key.label}`}
                aria-label={`Revoke ${row.key.label}`}
              >
                <ShieldOff className="size-3" aria-hidden="true" />
              </Button>
            )}
          </div>
        ),
      },
    ],
    [busyKeyId, chaosOutageVendors, copiedKeyId, handleCopy, handleRevoke, handleRotate, onManageRequest, pendingRevokeId, rotatedKeyId],
  );

  const activeFilterCount =
    (vendorFilter === 'ALL' ? 0 : 1) +
    (statusFilter === 'ALL' ? 0 : 1) +
    (searchQuery.trim().length === 0 ? 0 : 1);

  const clearFilters = (): void => {
    setSearchQuery('');
    setVendorFilter('ALL');
    setStatusFilter('ALL');
  };

  return (
    <section className="space-y-3" aria-label="Provider credentials">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[210px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search label, masked key or vendor"
            aria-label="Search credentials"
            className="h-8 w-full rounded-md border border-hairline bg-surface pl-8 pr-8 font-sans text-xs text-ink transition-all duration-150 placeholder:text-ink-muted hover:border-hairline-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 [&::-webkit-search-cancel-button]:appearance-none"
          />
          {searchQuery.length > 0 ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-[4px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div
          role="group"
          aria-label="Filter by vendor"
          className="flex max-w-full flex-wrap items-center gap-0.5 rounded-md border border-hairline bg-surface-subtle p-0.5"
        >
          <button
            type="button"
            onClick={() => setVendorFilter('ALL')}
            aria-pressed={vendorFilter === 'ALL'}
            className={cn(
              'inline-flex h-6.5 items-center gap-1.5 rounded-[4px] px-2 text-xs font-medium transition-colors duration-100',
              vendorFilter === 'ALL'
                ? 'border border-hairline bg-surface text-ink shadow-[0_1px_2px_rgba(16,18,22,0.04)] dark:shadow-none'
                : 'border border-transparent text-ink-muted hover:text-ink',
            )}
          >
            All
            <span className="font-mono text-xs tabular-nums text-ink-muted">{rows.length}</span>
          </button>
          {VENDOR_ORDER.map((vendor) => {
            const isActive = vendorFilter === vendor;
            return (
              <button
                key={vendor}
                type="button"
                onClick={() => setVendorFilter(vendor)}
                aria-pressed={isActive}
                className={cn(
                  'inline-flex h-6.5 items-center gap-1.5 rounded-[4px] px-2 text-xs font-medium transition-colors duration-100',
                  isActive
                    ? 'border border-hairline bg-surface text-ink shadow-[0_1px_2px_rgba(16,18,22,0.04)] dark:shadow-none'
                    : 'border border-transparent text-ink-muted hover:text-ink',
                )}
              >
                {VENDOR_LABEL[vendor]}
                <span className="font-mono text-xs tabular-nums text-ink-muted">
                  {vendorCounts[vendor]}
                </span>
              </button>
            );
          })}
        </div>

        <Select<StatusFilter>
          ariaLabel="Filter by status"
          value={statusFilter}
          options={statusOptions}
          onChange={setStatusFilter}
        />

        <span className="font-mono text-xs tabular-nums text-ink-muted">
          {filteredRows.length}/{rows.length}
          {activeFilterCount > 0 ? ' filtered' : ''}
        </span>

        <Button
          variant="primary"
          size="sm"
          className="ml-auto"
          leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
          onClick={onProvisionRequest}
        >
          Provision API Key
        </Button>
      </div>

      <DataGrid<FleetKeyRow, FleetSortField>
        data={filteredRows}
        columns={columns}
        getRowKey={(row) => row.key.id}
        pageSize={PAGE_SIZE}
        ariaLabel="Provider API credentials"
        emptyTitle="No credentials match"
        emptyDescription="Clear the search or filters, or provision a new provider key to populate the vault."
        emptyAction={
          activeFilterCount > 0 ? (
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : undefined
        }
        rowClassName={(row) =>
          row.status === 'CIRCUIT_OPEN' ? 'bg-status-critical-bg/25' : undefined
        }
      />
    </section>
  );
}
