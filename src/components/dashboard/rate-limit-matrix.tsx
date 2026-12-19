'use client';

import { AlertTriangle } from 'lucide-react';

import { Badge, healthStatusToBadgeVariant } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils/cn';
import { utilizationPct } from '@/lib/utils/fleet-display';
import { formatCompactNumber } from '@/lib/utils/formatters';
import { useFleetStore } from '@/store/use-fleet-store';
import { vendorForProviderId } from '@/lib/db/seed';
import type { ApiKeyCredential, LLMModelSpec, ProviderVendor } from '@/types/fleet';

const VENDOR_LABEL: Readonly<Record<ProviderVendor, string>> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  groq: 'Groq',
};

interface SaturationTone {
  readonly bar: string;
  readonly text: string;
  readonly variant: 'nominal' | 'degraded' | 'circuit_open';
}

const saturationTone = (percent: number, isCircuitOpen: boolean): SaturationTone => {
  if (isCircuitOpen || percent >= 90) {
    return {
      bar: 'bg-status-critical-bar',
      text: 'text-status-critical',
      variant: 'circuit_open',
    };
  }
  if (percent >= 70) {
    return {
      bar: 'bg-status-degraded-bar',
      text: 'text-status-degraded',
      variant: 'degraded',
    };
  }
  return { bar: 'bg-accent', text: 'text-ink-secondary', variant: 'nominal' };
};

interface SaturationBarProps {
  readonly label: string;
  readonly current: number;
  readonly limit: number;
  readonly isCircuitOpen: boolean;
}

function SaturationBar({ label, current, limit, isCircuitOpen }: SaturationBarProps) {
  const percent = utilizationPct(current, limit);
  const tone = saturationTone(percent, isCircuitOpen);

  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs tabular-nums">
        <span className="uppercase tracking-[0.08em] text-ink-muted">{label}</span>
        <span className="flex items-baseline gap-1.5">
          <span className={cn('font-mono font-medium', tone.text)}>{percent.toFixed(1)}%</span>
          <span className="font-mono text-ink-muted">
            {formatCompactNumber(current)}/{formatCompactNumber(limit)}
          </span>
        </span>
      </div>
      <div className="h-1 w-full overflow-hidden bg-surface-subtle">
        <div
          className={cn('h-full transition-[width] duration-300 ease-out', tone.bar)}
          style={{ width: `${Math.max(percent, percent > 0 ? 1 : 0)}%` }}
        />
      </div>
    </div>
  );
}

interface KeyRowProps {
  readonly apiKey: ApiKeyCredential;
  readonly model: LLMModelSpec | undefined;
  readonly isChaosActive: boolean;
}

function KeyRow({ apiKey, model, isChaosActive }: KeyRowProps) {
  const isCircuitOpen = apiKey.status === 'CIRCUIT_OPEN';

  return (
    <div className="grid gap-2 border-b border-hairline px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] sm:items-center sm:gap-6">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-xs font-medium text-ink">{apiKey.label}</span>
          <Badge variant={healthStatusToBadgeVariant(apiKey.status)} dot>
            {apiKey.status === 'CIRCUIT_OPEN'
              ? 'Circuit open'
              : apiKey.status === 'THROTTLED'
                ? 'Throttled'
                : apiKey.status === 'DEGRADED'
                  ? 'Degraded'
                  : 'Nominal'}
          </Badge>
        </div>
        <p className="mt-0.5 truncate text-xs text-ink-muted">
          {model?.displayName ?? apiKey.providerId} ·{' '}
          <span className="font-mono tabular-nums">{apiKey.maskedKey}</span>
        </p>
      </div>

      <div className="grid min-w-0 gap-2">
        <SaturationBar
          label="rpm"
          current={apiKey.rpmCurrent}
          limit={apiKey.rpmLimit}
          isCircuitOpen={isCircuitOpen}
        />
        <SaturationBar
          label="tpm"
          current={apiKey.tpmCurrent}
          limit={apiKey.tpmLimit}
          isCircuitOpen={isCircuitOpen}
        />
      </div>

      {isChaosActive ? (
        <div className="flex items-center gap-1.5 sm:col-span-2">
          <AlertTriangle className="size-3 text-status-critical" aria-hidden="true" />
          <span className="text-xs text-status-critical">
            Simulated outage · traffic rerouted to the fallback chain
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Live RPM/TPM saturation across every provisioned key, with thermal thresholds
 * and an inline chaos-outage indicator per vendor.
 */
export function RateLimitMatrix() {
  const apiKeys = useFleetStore((state) => state.apiKeys);
  const models = useFleetStore((state) => state.models);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);

  const sortedKeys = [...apiKeys].sort((left, right) => {
    const leftOutage = vendorForProviderId(left.providerId);
    const rightOutage = vendorForProviderId(right.providerId);
    return (
      leftOutage.localeCompare(rightOutage) || left.label.localeCompare(right.label)
    );
  });

  const throttledCount = apiKeys.filter(
    (key) => key.status === 'THROTTLED' || key.status === 'DEGRADED',
  ).length;

  return (
    <Card className="flex flex-col">
      <CardHeader
        actions={
          <>
            {chaosOutageVendors.size > 0 ? (
              <Badge variant="circuit_open" dot>
                {chaosOutageVendors.size} outage
              </Badge>
            ) : (
              <Badge variant="nominal" dot>
                All clear
              </Badge>
            )}
            {throttledCount > 0 ? (
              <Badge variant="degraded">{throttledCount} throttled</Badge>
            ) : null}
          </>
        }
      >
        <CardTitle>Rate limit saturation</CardTitle>
        <p className="mt-0.5 text-xs text-ink-muted">
          Live RPM / TPM headroom per provisioned key · thresholds 70% degraded · 90% critical
        </p>
      </CardHeader>

      <CardContent className="p-0">
        {sortedKeys.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs text-ink-muted">
            No provisioned keys — hydrate the fleet store to populate the matrix.
          </p>
        ) : (
          <div>
            {sortedKeys.map((apiKey) => {
              const vendor = vendorForProviderId(apiKey.providerId);
              return (
                <KeyRow
                  key={apiKey.id}
                  apiKey={apiKey}
                  model={models.find((model) => model.providerId === apiKey.providerId)}
                  isChaosActive={chaosOutageVendors.has(vendor)}
                />
              );
            })}
          </div>
        )}
      </CardContent>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-2.5 text-xs text-ink-muted">
        <span>{VENDOR_LABEL.deepseek} fallback tier absorbs overflow</span>
        <span className="font-mono tabular-nums">{apiKeys.length} keys tracked</span>
      </div>
    </Card>
  );
}
