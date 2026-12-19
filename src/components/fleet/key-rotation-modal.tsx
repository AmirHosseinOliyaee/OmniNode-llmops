'use client';

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, KeyRound, RefreshCw, ShieldOff } from 'lucide-react';

import { Badge, healthStatusToBadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import type { SelectOption } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils/cn';
import { PROVIDER_ID_BY_VENDOR } from '@/lib/db/seed';
import { HEALTH_STATUS_LABEL, VENDOR_LABEL, VENDOR_ORDER } from '@/lib/utils/fleet-display';
import { formatCurrency } from '@/lib/utils/formatters';
import { useFleetStore } from '@/store/use-fleet-store';
import type { ProviderId } from '@/types/common';
import type { ApiKeyCredential, ProviderVendor } from '@/types/fleet';

export type KeyRotationMode = 'provision' | 'manage';

export interface KeyRotationModalProps {
  readonly mode: KeyRotationMode;
  /** Credential under management; ignored in `provision` mode. */
  readonly targetKey: ApiKeyCredential | null;
  readonly onClose: () => void;
}

interface ProviderOption {
  readonly vendor: ProviderVendor;
  readonly providerId: ProviderId;
}

const INPUT_CLASS =
  'h-9 w-full rounded-md border border-hairline bg-surface px-2.5 font-sans text-xs text-ink transition-all duration-150 placeholder:text-ink-muted hover:border-hairline-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50';

const MONO_INPUT_CLASS = cn(INPUT_CLASS, 'font-mono tabular-nums');

interface FieldProps {
  readonly label: string;
  readonly hint?: string;
  readonly htmlFor?: string;
  readonly error?: string | null;
  readonly errorId?: string;
  readonly children: ReactNode;
}

function Field({ label, hint, htmlFor, error, errorId, children }: FieldProps) {
  const labelClass =
    'flex items-baseline justify-between gap-2 text-xs font-medium text-ink-secondary';
  const labelBody = (
    <>
      <span>{label}</span>
      {hint === undefined ? null : (
        <span className="font-mono text-xs tabular-nums text-ink-muted">{hint}</span>
      )}
    </>
  );

  return (
    <div>
      {htmlFor === undefined ? (
        <span className={labelClass}>{labelBody}</span>
      ) : (
        <label htmlFor={htmlFor} className={labelClass}>
          {labelBody}
        </label>
      )}
      <div className="mt-1.5">{children}</div>
      {error === undefined || error === null ? null : (
        <p
          id={errorId}
          role="alert"
          className="mt-1 flex items-start gap-1.5 text-xs leading-snug text-status-critical"
        >
          <AlertTriangle className="mt-px size-3 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

type FieldKey = 'label' | 'rpm' | 'tpm' | 'budget';
type FieldErrorMap = Partial<Record<FieldKey, string>>;

const FORM_ID = 'key-rotation-form';

const parsePositiveInt = (raw: string): number | null => {
  const value = Number(raw.replace(/[,\s]/g, ''));
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value);
};

const parseNonNegativeNumber = (raw: string): number | null => {
  const value = Number(raw.replace(/[,\s]/g, ''));
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.round(value * 100) / 100;
};

/**
 * Dual-mode credential dialog.
 *
 * `provision` creates a brand new key (vendor, label, RPM/TPM ceilings, budget
 * cap) and persists it through Dexie. `manage` edits the quota of an existing
 * credential, rotates its secret, or performs a two-step emergency revoke.
 */
export function KeyRotationModal({ mode, targetKey, onClose }: KeyRotationModalProps) {
  const models = useFleetStore((state) => state.models);
  const apiKeys = useFleetStore((state) => state.apiKeys);
  const provisionApiKey = useFleetStore((state) => state.provisionApiKey);
  const updateKeyQuota = useFleetStore((state) => state.updateKeyQuota);
  const rotateApiKey = useFleetStore((state) => state.rotateApiKey);
  const revokeApiKey = useFleetStore((state) => state.revokeApiKey);
  const { toast } = useToast();

  const providerOptions = useMemo<readonly ProviderOption[]>(() => {
    const resolved = new Map<ProviderVendor, ProviderId>();
    models.forEach((model) => {
      if (!resolved.has(model.vendor)) {
        resolved.set(model.vendor, model.providerId);
      }
    });

    const options: ProviderOption[] = [];
    VENDOR_ORDER.forEach((vendor) => {
      const providerId = resolved.get(vendor) ?? PROVIDER_ID_BY_VENDOR[vendor];
      options.push({ vendor, providerId });
    });
    return options;
  }, [models]);

  const vendorOptions = useMemo<readonly SelectOption<ProviderVendor>[]>(
    () =>
      providerOptions.map((option) => ({
        value: option.vendor,
        label: VENDOR_LABEL[option.vendor],
      })),
    [providerOptions],
  );

  const [providerVendor, setProviderVendor] = useState<ProviderVendor>(
    () => providerOptions[0]?.vendor ?? 'deepseek',
  );
  const [label, setLabel] = useState<string>('');
  const [rpmInput, setRpmInput] = useState<string>(() => {
    if (mode === 'manage' && targetKey !== null) {
      return String(targetKey.rpmLimit);
    }
    return '1500';
  });
  const [tpmInput, setTpmInput] = useState<string>(() => {
    if (mode === 'manage' && targetKey !== null) {
      return String(targetKey.tpmLimit);
    }
    return '3000000';
  });
  const [budgetInput, setBudgetInput] = useState<string>(() => {
    if (mode === 'manage' && targetKey !== null) {
      return String(targetKey.monthlyBudgetCapUsd);
    }
    return '1000';
  });

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [issuedMaskedKey, setIssuedMaskedKey] = useState<string | null>(null);
  const [revokeStage, setRevokeStage] = useState<'idle' | 'confirm'>('idle');
  const [quotaSaved, setQuotaSaved] = useState(false);

  const liveKey =
    mode === 'manage' && targetKey !== null
      ? (apiKeys.find((key) => key.id === targetKey.id) ?? targetKey)
      : null;

  const clearFieldError = (key: FieldKey): void => {
    setFieldErrors((current) => {
      if (current[key] === undefined) {
        return current;
      }
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const handleVendorChange = (vendor: ProviderVendor): void => {
    setProviderVendor(vendor);
    const model = models.find((candidate) => candidate.vendor === vendor);
    if (model !== undefined) {
      setRpmInput(String(model.defaultRpmLimit));
      setTpmInput(String(model.defaultTpmLimit));
    }
  };

  const handleProvision = async (): Promise<void> => {
    const provider = providerOptions.find((option) => option.vendor === providerVendor);
    const trimmedLabel = label.trim();
    const rpmLimit = parsePositiveInt(rpmInput);
    const tpmLimit = parsePositiveInt(tpmInput);
    const budgetCap = parseNonNegativeNumber(budgetInput);

    const nextFieldErrors: FieldErrorMap = {};
    if (trimmedLabel.length < 3) {
      nextFieldErrors.label = 'Enter a key label of at least 3 characters.';
    }
    if (rpmLimit === null) {
      nextFieldErrors.rpm = 'RPM limit must be a positive whole number.';
    }
    if (tpmLimit === null) {
      nextFieldErrors.tpm = 'TPM limit must be a positive whole number.';
    }
    if (budgetCap === null || budgetCap <= 0) {
      nextFieldErrors.budget = 'Monthly budget cap must be greater than zero.';
    }

    if (provider === undefined) {
      setError('Select a provider to provision against.');
      return;
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setError(null);
      setFieldErrors(nextFieldErrors);
      return;
    }
    if (rpmLimit === null || tpmLimit === null || budgetCap === null) {
      return;
    }

    setError(null);
    setFieldErrors({});
    setIsSubmitting(true);
    try {
      await provisionApiKey({
        providerId: provider.providerId,
        label: trimmedLabel,
        rpmLimit,
        tpmLimit,
        monthlyBudgetCapUsd: budgetCap,
      });
      toast({
        title: 'API key provisioned',
        description: `${trimmedLabel} · ${VENDOR_LABEL[provider.vendor]}`,
        tone: 'nominal',
      });
      onClose();
    } catch (cause: unknown) {
      console.error('[omninode] failed to provision API key', cause);
      setError('Could not persist the credential to IndexedDB. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveQuota = async (): Promise<void> => {
    if (liveKey === null) {
      return;
    }

    const rpmLimit = parsePositiveInt(rpmInput);
    const budgetCap = parseNonNegativeNumber(budgetInput);

    const nextFieldErrors: FieldErrorMap = {};
    if (rpmLimit === null) {
      nextFieldErrors.rpm = 'RPM limit must be a positive whole number.';
    }
    if (budgetCap === null) {
      nextFieldErrors.budget = 'Monthly budget cap must be zero or greater.';
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setError(null);
      setFieldErrors(nextFieldErrors);
      return;
    }
    if (rpmLimit === null || budgetCap === null) {
      return;
    }

    setError(null);
    setFieldErrors({});
    setIsSubmitting(true);
    try {
      await updateKeyQuota(liveKey.id, rpmLimit, budgetCap);
      setQuotaSaved(true);
      toast({
        title: 'Quota updated',
        description: `${liveKey.label} · ${rpmLimit.toLocaleString('en-US')} RPM · ${formatCurrency(budgetCap)} cap`,
        tone: 'nominal',
      });
    } catch (cause: unknown) {
      console.error('[omninode] failed to update key quota', cause);
      setError('Could not save the quota. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRotate = async (): Promise<void> => {
    if (liveKey === null) {
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      await rotateApiKey(liveKey.id);
      const rotated = useFleetStore.getState().apiKeys.find((key) => key.id === liveKey.id);
      setIssuedMaskedKey(rotated?.maskedKey ?? null);
      setQuotaSaved(false);
      toast({
        title: 'Secret rotated',
        description: `${liveKey.label} issued a new masked key preview`,
        tone: 'nominal',
      });
    } catch (cause: unknown) {
      console.error('[omninode] failed to rotate API key', cause);
      setError('Rotation failed. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevoke = async (): Promise<void> => {
    if (liveKey === null) {
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      await revokeApiKey(liveKey.id);
      toast({
        title: 'Credential revoked',
        description: `${liveKey.label} circuit opened and live RPM zeroed`,
        tone: 'critical',
      });
      onClose();
    } catch (cause: unknown) {
      console.error('[omninode] failed to revoke API key', cause);
      setError('Revoke failed. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const footer =
    mode === 'provision' ? (
      <>
        <Button variant="ghost" size="sm" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          type="submit"
          form={FORM_ID}
          leadingIcon={<KeyRound className="size-3.5" aria-hidden="true" />}
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Provisioning…' : 'Provision key'}
        </Button>
      </>
    ) : (
      <>
        <Button variant="ghost" size="sm" onClick={onClose} disabled={isSubmitting}>
          Close
        </Button>
        <Button
          variant="primary"
          size="sm"
          type="submit"
          form={FORM_ID}
          disabled={isSubmitting}
        >
          {quotaSaved ? 'Quota saved' : 'Save quota'}
        </Button>
      </>
    );

  return (
    <Modal
      open
      onClose={onClose}
      className="max-w-lg"
      title={mode === 'provision' ? 'Provision API Key' : 'Manage Credential'}
      description={
        mode === 'provision'
          ? 'Create a provider credential with explicit rate and budget ceilings. Stored locally in IndexedDB.'
          : 'Adjust quota ceilings, rotate the secret, or revoke access immediately.'
      }
      footer={footer}
    >
      {error !== null ? (
        <p
          role="alert"
          className="mb-3 flex items-start gap-1.5 rounded-md border border-status-critical-border bg-status-critical-bg px-2.5 py-1.5 text-xs leading-relaxed text-status-critical"
        >
          <AlertTriangle className="mt-px size-3 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}

      {mode === 'provision' ? (
        <form
          id={FORM_ID}
          noValidate
          className="space-y-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            void handleProvision();
          }}
        >
          <Field label="Provider">
            <Select<ProviderVendor>
              ariaLabel="Provider"
              value={providerVendor}
              options={vendorOptions}
              onChange={handleVendorChange}
              size="md"
              fullWidth
            />
          </Field>

          <Field
            label="Key label"
            hint="environment-scoped"
            htmlFor="key-label"
            error={fieldErrors.label ?? null}
            errorId="key-label-error"
          >
            <input
              id="key-label"
              value={label}
              onChange={(event) => {
                setLabel(event.target.value);
                clearFieldError('label');
              }}
              placeholder="prod-eu-west-canary"
              aria-invalid={fieldErrors.label !== undefined}
              aria-describedby={fieldErrors.label === undefined ? undefined : 'key-label-error'}
              className={cn(
                INPUT_CLASS,
                fieldErrors.label !== undefined &&
                  'border-status-critical focus:border-status-critical focus:ring-status-critical/20',
              )}
              autoComplete="off"
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="RPM limit"
              hint="requests / min"
              htmlFor="key-rpm"
              error={fieldErrors.rpm ?? null}
              errorId="key-rpm-error"
            >
              <input
                id="key-rpm"
                inputMode="numeric"
                value={rpmInput}
                onChange={(event) => {
                  setRpmInput(event.target.value);
                  clearFieldError('rpm');
                }}
                aria-invalid={fieldErrors.rpm !== undefined}
                aria-describedby={fieldErrors.rpm === undefined ? undefined : 'key-rpm-error'}
                className={cn(
                  MONO_INPUT_CLASS,
                  fieldErrors.rpm !== undefined &&
                    'border-status-critical focus:border-status-critical focus:ring-status-critical/20',
                )}
              />
            </Field>
            <Field
              label="TPM limit"
              hint="tokens / min"
              htmlFor="key-tpm"
              error={fieldErrors.tpm ?? null}
              errorId="key-tpm-error"
            >
              <input
                id="key-tpm"
                inputMode="numeric"
                value={tpmInput}
                onChange={(event) => {
                  setTpmInput(event.target.value);
                  clearFieldError('tpm');
                }}
                aria-invalid={fieldErrors.tpm !== undefined}
                aria-describedby={fieldErrors.tpm === undefined ? undefined : 'key-tpm-error'}
                className={cn(
                  MONO_INPUT_CLASS,
                  fieldErrors.tpm !== undefined &&
                    'border-status-critical focus:border-status-critical focus:ring-status-critical/20',
                )}
              />
            </Field>
          </div>

          <Field
            label="Monthly budget cap"
            hint="USD"
            htmlFor="key-budget"
            error={fieldErrors.budget ?? null}
            errorId="key-budget-error"
          >
            <input
              id="key-budget"
              inputMode="decimal"
              value={budgetInput}
              onChange={(event) => {
                setBudgetInput(event.target.value);
                clearFieldError('budget');
              }}
              aria-invalid={fieldErrors.budget !== undefined}
              aria-describedby={fieldErrors.budget === undefined ? undefined : 'key-budget-error'}
              className={cn(
                MONO_INPUT_CLASS,
                fieldErrors.budget !== undefined &&
                  'border-status-critical focus:border-status-critical focus:ring-status-critical/20',
              )}
            />
          </Field>

          <p className="border-t border-hairline pt-3 text-xs leading-relaxed text-ink-muted">
            The masked secret is generated locally and never leaves this browser. Rotating the
            credential later issues a new preview instantly.
          </p>
        </form>
      ) : liveKey === null ? null : (
        <form
          id={FORM_ID}
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSaveQuota();
          }}
        >
          <div className="rounded-md border border-hairline bg-surface-subtle/50 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-medium text-ink">{liveKey.label}</span>
              <Badge variant={healthStatusToBadgeVariant(liveKey.status)} dot>
                {HEALTH_STATUS_LABEL[liveKey.status]}
              </Badge>
            </div>
            <p className="mt-1 font-mono text-xs tabular-nums text-ink-secondary">
              {issuedMaskedKey ?? liveKey.maskedKey}
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-ink-muted">
              <span>spend {formatCurrency(liveKey.monthlySpendUsd)}</span>
              <span>·</span>
              <span>tpm {liveKey.tpmLimit.toLocaleString('en-US')}</span>
              <span>·</span>
              <span>rpm {liveKey.rpmCurrent.toLocaleString('en-US')}</span>
            </p>
            {issuedMaskedKey !== null ? (
              <p className="mt-2 inline-flex items-center gap-1 rounded border border-status-nominal-border bg-status-nominal-bg px-1.5 py-0.5 text-xs font-medium text-status-nominal">
                <RefreshCw className="size-2.5" aria-hidden="true" />
                New secret issued
              </p>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="RPM limit"
              hint="requests / min"
              htmlFor="manage-rpm"
              error={fieldErrors.rpm ?? null}
              errorId="manage-rpm-error"
            >
              <input
                id="manage-rpm"
                inputMode="numeric"
                value={rpmInput}
                onChange={(event) => {
                  setRpmInput(event.target.value);
                  setQuotaSaved(false);
                  clearFieldError('rpm');
                }}
                aria-invalid={fieldErrors.rpm !== undefined}
                aria-describedby={fieldErrors.rpm === undefined ? undefined : 'manage-rpm-error'}
                className={cn(
                  MONO_INPUT_CLASS,
                  fieldErrors.rpm !== undefined &&
                    'border-status-critical focus:border-status-critical focus:ring-status-critical/20',
                )}
              />
            </Field>
            <Field
              label="Monthly budget cap"
              hint="USD"
              htmlFor="manage-budget"
              error={fieldErrors.budget ?? null}
              errorId="manage-budget-error"
            >
              <input
                id="manage-budget"
                inputMode="decimal"
                value={budgetInput}
                onChange={(event) => {
                  setBudgetInput(event.target.value);
                  setQuotaSaved(false);
                  clearFieldError('budget');
                }}
                aria-invalid={fieldErrors.budget !== undefined}
                aria-describedby={
                  fieldErrors.budget === undefined ? undefined : 'manage-budget-error'
                }
                className={cn(
                  MONO_INPUT_CLASS,
                  fieldErrors.budget !== undefined &&
                    'border-status-critical focus:border-status-critical focus:ring-status-critical/20',
                )}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink">Rotate secret</p>
              <p className="text-xs text-ink-muted">
                Issues a new masked key preview for this credential.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<RefreshCw className="size-3.5" aria-hidden="true" />}
              onClick={() => {
                void handleRotate();
              }}
              disabled={isSubmitting}
            >
              Rotate key
            </Button>
          </div>

          <div className="rounded-md border border-status-critical-border bg-status-critical-bg/60 px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-xs font-medium text-status-critical">
              <ShieldOff className="size-3.5" aria-hidden="true" />
              Emergency revoke
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
              Opens the circuit immediately and zeroes live RPM. The credential stays listed for
              audit.
            </p>
            <div className="mt-2 flex items-center gap-1.5">
              {liveKey.status === 'CIRCUIT_OPEN' ? (
                <Badge variant="circuit_open" dot>
                  Already revoked
                </Badge>
              ) : revokeStage === 'confirm' ? (
                <>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      void handleRevoke();
                    }}
                    disabled={isSubmitting}
                  >
                    Confirm revoke
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setRevokeStage('idle')}
                    disabled={isSubmitting}
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <Button
                  variant="danger"
                  size="sm"
                  leadingIcon={<ShieldOff className="size-3.5" aria-hidden="true" />}
                  onClick={() => setRevokeStage('confirm')}
                  disabled={isSubmitting}
                >
                  Revoke key
                </Button>
              )}
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
