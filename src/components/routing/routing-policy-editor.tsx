'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Copy } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils/cn';
import { formatRelativeTime } from '@/lib/utils/formatters';
import {
  ROLE_LABEL,
  TRIGGER_DEFAULT_THRESHOLD,
  TRIGGER_DESCRIPTION,
  TRIGGER_LABEL,
  TRIGGER_ORDER,
} from '@/lib/utils/routing-display';
import { useRoutingStore } from '@/store/use-routing-store';
import type { PolicyId } from '@/types/common';
import type { TriggerConditionType } from '@/types/routing';

const MIN_THRESHOLD_MS = 100;
const MAX_THRESHOLD_MS = 60_000;

interface ThresholdValidation {
  readonly value: number | null;
  readonly error: string | null;
}

const validateThreshold = (raw: string): ThresholdValidation => {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { value: null, error: 'Enter a latency threshold in milliseconds.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    return { value: null, error: 'Threshold must be a whole number of milliseconds.' };
  }
  if (parsed < MIN_THRESHOLD_MS || parsed > MAX_THRESHOLD_MS) {
    return {
      value: null,
      error: `Threshold must be between ${MIN_THRESHOLD_MS.toLocaleString('en-US')} and ${MAX_THRESHOLD_MS.toLocaleString('en-US')} ms.`,
    };
  }
  return { value: parsed, error: null };
};

interface ThresholdDraft {
  readonly policyId: PolicyId;
  readonly baseThreshold: number;
  readonly value: string;
  readonly error: string | null;
}

/**
 * Policy switcher, trigger matrix and a copyable declarative spec.
 *
 * Selecting a policy only changes what the configurator inspects; activating it
 * rewrites `isActive` across every policy (persisted to IndexedDB) so the live
 * telemetry engine immediately routes through the new chain.
 */
export function RoutingPolicyEditor() {
  const policies = useRoutingStore((state) => state.policies);
  const selectedPolicyId = useRoutingStore((state) => state.selectedPolicyId);
  const selectPolicy = useRoutingStore((state) => state.selectPolicy);
  const setActivePolicy = useRoutingStore((state) => state.setActivePolicy);
  const toggleTriggerCondition = useRoutingStore((state) => state.toggleTriggerCondition);
  const updateTriggerThreshold = useRoutingStore((state) => state.updateTriggerThreshold);
  const { toast } = useToast();

  const [isSpecOpen, setIsSpecOpen] = useState(false);
  const [hasCopied, setHasCopied] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [togglingCondition, setTogglingCondition] = useState<TriggerConditionType | null>(null);
  const [thresholdDraft, setThresholdDraft] = useState<ThresholdDraft | null>(null);
  const [isSavingThreshold, setIsSavingThreshold] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  const policy =
    policies.find((candidate) => candidate.id === selectedPolicyId) ??
    policies.find((candidate) => candidate.isActive) ??
    policies[0];

  const policyJson = useMemo(() => {
    if (policy === undefined) {
      return '';
    }
    return JSON.stringify(
      {
        id: policy.id,
        name: policy.name,
        isActive: policy.isActive,
        triggers: policy.triggers,
        nodes: policy.nodes.map((node) => ({
          id: node.id,
          role: node.role,
          modelId: node.modelId,
          weightPct: node.weightPct,
          maxRetries: node.maxRetries,
          timeoutMs: node.timeoutMs,
        })),
        updatedAt: new Date(policy.updatedAt).toISOString(),
      },
      null,
      2,
    );
  }, [policy]);

  const copySpec = async (): Promise<void> => {
    if (policyJson.length === 0) {
      return;
    }
    if (typeof navigator === 'undefined' || navigator.clipboard === undefined) {
      toast({
        title: 'Copy unavailable',
        description: 'Clipboard access is blocked in this browser context.',
        tone: 'degraded',
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(policyJson);
      setHasCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setHasCopied(false);
        copyTimerRef.current = null;
      }, 1_800);
      toast({
        title: 'Policy JSON copied',
        description: policy?.name ?? 'Routing policy',
        tone: 'neutral',
      });
    } catch (error: unknown) {
      console.error('[omninode] failed to copy routing policy JSON', error);
      toast({
        title: 'Copy failed',
        description: 'The policy JSON could not be copied to the clipboard.',
        tone: 'critical',
      });
    }
  };

  const toggleTrigger = (policyId: PolicyId, condition: TriggerConditionType): void => {
    if (togglingCondition !== null) {
      return;
    }
    const threshold = TRIGGER_DEFAULT_THRESHOLD[condition];
    setTogglingCondition(condition);
    void toggleTriggerCondition(
      policyId,
      threshold === null ? { condition } : { condition, thresholdValue: threshold },
    )
      .catch((error: unknown) => {
        console.error('[omninode] failed to toggle trigger condition', error);
        toast({
          title: 'Trigger update failed',
          description: 'The trigger change could not be saved to IndexedDB. Try again.',
          tone: 'critical',
        });
      })
      .finally(() => {
        setTogglingCondition(null);
      });
  };

  const activatePolicy = async (policyId: PolicyId, name: string): Promise<void> => {
    if (isActivating) {
      return;
    }
    setIsActivating(true);
    try {
      await setActivePolicy(policyId);
      toast({
        title: 'Active routing policy switched',
        description: `${name} now drives live telemetry`,
        tone: 'nominal',
      });
    } catch (error: unknown) {
      console.error('[omninode] failed to activate routing policy', error);
      toast({
        title: 'Policy switch failed',
        description: 'The active policy could not be saved to IndexedDB. Try again.',
        tone: 'critical',
      });
    } finally {
      setIsActivating(false);
    }
  };

  const latencyTrigger = policy?.triggers.find(
    (trigger) => trigger.condition === 'LATENCY_EXCEEDS_MS',
  );
  const latencyThreshold = latencyTrigger?.thresholdValue ?? 1_800;

  const draftMatches =
    thresholdDraft !== null &&
    thresholdDraft.policyId === policy?.id &&
    thresholdDraft.baseThreshold === latencyThreshold;
  const thresholdValue = draftMatches ? thresholdDraft.value : String(latencyThreshold);
  const thresholdError = draftMatches ? thresholdDraft.error : null;

  const commitThreshold = (policyId: PolicyId, raw: string): void => {
    if (isSavingThreshold) {
      return;
    }
    const validation = validateThreshold(raw);
    if (validation.value === null) {
      setThresholdDraft({
        policyId,
        baseThreshold: latencyThreshold,
        value: raw,
        error: validation.error ?? 'Invalid threshold.',
      });
      return;
    }
    if (validation.value === latencyThreshold) {
      setThresholdDraft(null);
      return;
    }
    setIsSavingThreshold(true);
    setThresholdDraft({
      policyId,
      baseThreshold: latencyThreshold,
      value: raw,
      error: null,
    });
    void updateTriggerThreshold(policyId, 'LATENCY_EXCEEDS_MS', validation.value)
      .then(() => {
        setThresholdDraft(null);
      })
      .catch((error: unknown) => {
        console.error('[omninode] failed to update latency threshold', error);
        setThresholdDraft({
          policyId,
          baseThreshold: latencyThreshold,
          value: raw,
          error: 'Could not save the threshold. Try again.',
        });
        toast({
          title: 'Threshold update failed',
          description: 'The latency threshold could not be saved to IndexedDB. Try again.',
          tone: 'critical',
        });
      })
      .finally(() => {
        setIsSavingThreshold(false);
      });
  };

  return (
    <Card>
      <CardHeader
        actions={
          <Badge variant="neutral" mono>
            {policies.length} policies
          </Badge>
        }
      >
        <CardTitle>Policies & Triggers</CardTitle>
        <p className="mt-0.5 text-xs text-ink-muted">
          Failover conditions evaluated before traffic leaves the primary node
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
            Routing policies
          </p>

          <ul className="space-y-1">
            {policies.map((candidate) => {
              const isSelected = candidate.id === policy?.id;
              return (
                <li key={candidate.id}>
                  <button
                    type="button"
                    onClick={() => selectPolicy(candidate.id)}
                    aria-pressed={isSelected}
                    className={cn(
                      'w-full rounded-md border px-2.5 py-2 text-left transition-colors duration-100',
                      isSelected
                        ? 'border-hairline-strong bg-surface-subtle'
                        : 'border-transparent hover:bg-surface-subtle/60',
                    )}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span
                          className={cn(
                            'block truncate text-xs leading-snug',
                            isSelected ? 'font-medium text-ink' : 'text-ink-secondary',
                          )}
                        >
                          {candidate.name}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-muted">
                          <span className="font-mono tabular-nums">
                            {candidate.nodes.length} nodes
                          </span>
                          <span className="h-2.5 w-px bg-hairline" aria-hidden="true" />
                          <span className="font-mono tabular-nums">
                            {candidate.triggers.length} triggers
                          </span>
                          <span className="h-2.5 w-px bg-hairline" aria-hidden="true" />
                          <span>{formatRelativeTime(candidate.updatedAt)}</span>
                        </span>
                      </span>
                      {candidate.isActive ? (
                        <Badge variant="info" dot>
                          Active
                        </Badge>
                      ) : (
                        <span
                          className="mt-0.5 size-1.5 shrink-0 rounded-full bg-hairline-strong"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {policy === undefined ? null : policy.isActive ? (
            <p className="rounded-md border border-status-nominal-border bg-status-nominal-bg px-2.5 py-1.5 text-xs text-status-nominal">
              Activating: live telemetry routes through this chain.
            </p>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              disabled={isActivating}
              onClick={() => {
                void activatePolicy(policy.id, policy.name);
              }}
            >
              {isActivating ? 'Activating…' : 'Set as Active Policy'}
            </Button>
          )}
        </div>

        <div className="space-y-1.5 border-t border-hairline pt-3.5">
          <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
            Trigger conditions
          </p>

          {policy === undefined ? (
            <p className="py-4 text-center text-xs text-ink-muted">
              No policy selected.
            </p>
          ) : (
            <ul className="space-y-1">
              {TRIGGER_ORDER.map((condition) => {
                const isEnabled = policy.triggers.some(
                  (trigger) => trigger.condition === condition,
                );
                return (
                  <li key={condition}>
                    <div
                      className={cn(
                        'flex items-start justify-between gap-2.5 rounded-md border px-2.5 py-2 transition-colors duration-150',
                        isEnabled
                          ? 'border-hairline-strong bg-surface-subtle'
                          : 'border-hairline bg-surface hover:bg-surface-subtle/60',
                      )}
                    >
                      <div className="min-w-0 cursor-pointer" onClick={() => toggleTrigger(policy.id, condition)}>
                        <span className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              'text-xs leading-none',
                              isEnabled ? 'font-medium text-ink' : 'text-ink-secondary',
                            )}
                          >
                            {TRIGGER_LABEL[condition]}
                          </span>
                          {condition === 'LATENCY_EXCEEDS_MS' && isEnabled ? (
                            <span className="font-mono text-xs tabular-nums text-ink-muted">
                              {latencyThreshold.toLocaleString('en-US')}ms
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-1 block text-xs leading-snug text-ink-muted">
                          {TRIGGER_DESCRIPTION[condition]}
                        </span>
                      </div>
                      <Switch
                        checked={isEnabled}
                        disabled={togglingCondition === condition}
                        onCheckedChange={() => toggleTrigger(policy.id, condition)}
                        aria-label={`Toggle ${TRIGGER_LABEL[condition]}`}
                      />
                    </div>

                    {condition === 'LATENCY_EXCEEDS_MS' && isEnabled ? (
                      <>
                        <div className="mt-1 flex items-center gap-2 rounded-md border border-hairline bg-surface px-2.5 py-1.5">
                          <label
                            htmlFor={`latency-threshold-${policy.id}`}
                            className="text-xs uppercase tracking-[0.06em] text-ink-muted"
                          >
                            threshold
                          </label>
                          <div className="ml-auto flex items-center gap-1">
                            <input
                              id={`latency-threshold-${policy.id}`}
                              type="number"
                              inputMode="numeric"
                              min={MIN_THRESHOLD_MS}
                              max={MAX_THRESHOLD_MS}
                              step={100}
                              value={thresholdValue}
                              disabled={isSavingThreshold}
                              aria-invalid={thresholdError !== null}
                              aria-describedby={
                                thresholdError === null
                                  ? undefined
                                  : `latency-threshold-error-${policy.id}`
                              }
                              onChange={(event) =>
                                setThresholdDraft({
                                  policyId: policy.id,
                                  baseThreshold: latencyThreshold,
                                  value: event.target.value,
                                  error: null,
                                })
                              }
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  commitThreshold(policy.id, event.currentTarget.value);
                                }
                              }}
                              onBlur={(event) => {
                                commitThreshold(policy.id, event.currentTarget.value);
                              }}
                              className={cn(
                                'h-7 w-20 rounded-md border border-hairline bg-surface px-1.5 text-right font-mono text-xs tabular-nums text-ink transition-all duration-150 hover:border-hairline-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50',
                                thresholdError !== null &&
                                  'border-status-critical focus:border-status-critical focus:ring-status-critical/20',
                              )}
                            />
                            <span className="font-mono text-xs uppercase tracking-[0.06em] text-ink-muted">
                              ms
                            </span>
                          </div>
                        </div>
                        {thresholdError === null ? null : (
                          <p
                            id={`latency-threshold-error-${policy.id}`}
                            role="alert"
                            className="mt-1 flex items-start gap-1.5 px-1 text-xs leading-snug text-status-critical"
                          >
                            <AlertTriangle
                              className="mt-px size-3 shrink-0"
                              aria-hidden="true"
                            />
                            <span>{thresholdError}</span>
                          </p>
                        )}
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-hairline pt-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsSpecOpen((open) => !open)}
              aria-expanded={isSpecOpen}
              aria-controls="routing-policy-spec"
              className="flex min-w-0 items-center gap-1.5 text-xs font-medium uppercase tracking-[0.08em] text-ink-muted transition-colors hover:text-ink"
            >
              <ChevronDown
                className={cn(
                  'size-3 shrink-0 transition-transform duration-150',
                  isSpecOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
              Declarative spec
            </button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void copySpec()}
              disabled={policyJson.length === 0}
              leadingIcon={
                hasCopied ? (
                  <Check className="omninode-check-pop size-3" aria-hidden="true" />
                ) : (
                  <Copy className="size-3" aria-hidden="true" />
                )
              }
            >
              {hasCopied ? 'Copied' : 'Copy Policy JSON'}
            </Button>
          </div>

          {isSpecOpen ? (
            <pre
              id="routing-policy-spec"
              className="mt-2 max-h-64 overflow-auto rounded-md border border-hairline bg-surface-subtle/60 p-2.5 font-mono text-xs leading-relaxed tabular-nums text-ink-secondary"
            >
              {policyJson.length === 0 ? 'No policy selected.' : policyJson}
            </pre>
          ) : null}

          {policy === undefined ? null : (
            <p className="mt-2 text-xs text-ink-muted">
              chain:{' '}
              <span className="font-mono tabular-nums text-ink-secondary">
                {policy.nodes
                  .map((node) => ROLE_LABEL[node.role])
                  .join(' → ')}
              </span>
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
