'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Copy } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Drawer } from '@/components/ui/drawer';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils/cn';
import {
  formatCompactNumber,
  formatCurrency,
  formatLatency,
} from '@/lib/utils/formatters';
import { useFleetStore } from '@/store/use-fleet-store';
import { useTraceStore } from '@/store/use-trace-store';
import type { SpanKind, SpanOutcome, TraceSpan } from '@/types/traces';

const KIND_LABEL: Readonly<Record<SpanKind, string>> = {
  AGENT_PLANNER: 'Agent planner',
  LLM_CALL: 'LLM call',
  TOOL_EXECUTION: 'Tool execution',
  RETRIEVAL: 'Retrieval',
  FALLBACK_SWITCH: 'Fallback switch',
};

const clampProgress = (value: number): number => Math.min(100, Math.max(0, value));

interface FieldProps {
  readonly label: string;
  readonly value: string;
  readonly mono?: boolean;
}

function Field({ label, value, mono = true }: FieldProps) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-[0.08em] text-ink-muted">{label}</dt>
      <dd
        className={cn(
          'mt-0.5 truncate text-xs text-ink',
          mono && 'font-mono text-xs tabular-nums',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

interface OutcomePanelProps {
  readonly outcome: SpanOutcome;
}

function OutcomePanel({ outcome }: OutcomePanelProps) {
  switch (outcome.status) {
    case 'SUCCESS':
      return (
        <div className="flex items-start gap-2 rounded-md border border-status-nominal-border bg-status-nominal-bg px-3 py-2.5">
          <Check className="mt-[1px] size-3.5 shrink-0 text-status-nominal" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-status-nominal">Span completed</p>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-status-nominal/90">
              {outcome.outputTokens === undefined
                ? 'no output tokens returned'
                : `${formatCompactNumber(outcome.outputTokens)} output tokens confirmed`}
            </p>
          </div>
        </div>
      );
    case 'ERROR':
      return (
        <div className="rounded-md border border-status-critical-border bg-status-critical-bg px-3 py-2.5">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="size-3.5 shrink-0 text-status-critical"
              aria-hidden="true"
            />
            <p className="text-xs font-medium text-status-critical">Span failed</p>
            <Badge variant="circuit_open" mono className="ml-auto">
              {outcome.errorCode}
            </Badge>
          </div>
          <p className="mt-1.5 break-words font-mono text-xs leading-relaxed text-status-critical/90">
            {outcome.message}
          </p>
        </div>
      );
    case 'RUNNING':
      return (
        <div className="rounded-md border border-hairline bg-surface-subtle/50 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink">Still running</p>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              {Math.round(outcome.progressPct)}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200"
              style={{ width: `${clampProgress(outcome.progressPct)}%` }}
            />
          </div>
        </div>
      );
  }
}

/** Finds the span index inside span-start order for the stepper. */
const orderSpans = (spans: readonly TraceSpan[]): readonly TraceSpan[] =>
  spans.slice().sort((left, right) => left.startTimeMs - right.startTimeMs);

/**
 * Slide-over inspector for the selected span: outcome, token/cost breakdown,
 * raw metadata JSON and sequential previous/next navigation.
 */
export function SpanDetailInspector() {
  const traces = useTraceStore((state) => state.traces);
  const activeTraceId = useTraceStore((state) => state.activeTraceId);
  const selectedSpanId = useTraceStore((state) => state.selectedSpanId);
  const selectSpan = useTraceStore((state) => state.selectSpan);
  const models = useFleetStore((state) => state.models);
  const { toast } = useToast();

  const [copiedSpanId, setCopiedSpanId] = useState<string | null>(null);
  const hasCopied = copiedSpanId === selectedSpanId;
  const copyTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  const trace = useMemo(
    () => traces.find((candidate) => candidate.id === activeTraceId) ?? null,
    [traces, activeTraceId],
  );
  const orderedSpans = useMemo(
    () => (trace === null ? [] : orderSpans(trace.spans)),
    [trace],
  );
  const selectedIndex = orderedSpans.findIndex((span) => span.id === selectedSpanId);
  const span = selectedIndex >= 0 ? orderedSpans[selectedIndex] : null;

  const metadataJson = useMemo(
    () => (span === null ? '' : JSON.stringify(span.metadata, null, 2)),
    [span],
  );

  const copyMetadata = useCallback(() => {
    if (metadataJson.length === 0) {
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
    void navigator.clipboard
      .writeText(metadataJson)
      .then(() => {
        setCopiedSpanId(selectedSpanId);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedSpanId((current) => (current === selectedSpanId ? null : current));
        }, 1_600);
        toast({
          title: 'Span JSON copied',
          description: 'Span metadata copied to clipboard',
          tone: 'neutral',
        });
      })
      .catch((error: unknown) => {
        console.error('[omninode] failed to copy span metadata', error);
        toast({
          title: 'Copy failed',
          description: 'Span metadata could not be copied to the clipboard.',
          tone: 'critical',
        });
      });
  }, [metadataJson, selectedSpanId, toast]);

  if (span === null || trace === null) {
    return null;
  }

  const startOffsetMs = Math.max(0, span.startTimeMs - trace.startedAt);
  const model = span.modelId === undefined
    ? undefined
    : models.find((candidate) => candidate.id === span.modelId);
  const totalTokens = span.promptTokens + span.completionTokens;
  const promptPct = totalTokens > 0 ? (span.promptTokens / totalTokens) * 100 : 0;
  const completionPct = totalTokens > 0 ? 100 - promptPct : 0;
  const previousSpan = selectedIndex > 0 ? orderedSpans[selectedIndex - 1] : null;
  const nextSpan =
    selectedIndex >= 0 && selectedIndex < orderedSpans.length - 1
      ? orderedSpans[selectedIndex + 1]
      : null;

  const headerActions = (
    <span className="font-mono text-xs tabular-nums text-ink-muted">
      {String(selectedIndex + 1).padStart(2, '0')} / {String(orderedSpans.length).padStart(2, '0')}
    </span>
  );

  const footer = (
    <div className="flex items-center justify-between gap-2">
      <Button
        variant="secondary"
        size="sm"
        leadingIcon={<ArrowLeft className="size-3.5" aria-hidden="true" />}
        disabled={previousSpan === null}
        onClick={() => {
          if (previousSpan !== null) {
            selectSpan(previousSpan.id);
          }
        }}
      >
        Previous
      </Button>
      <Button
        variant="secondary"
        size="sm"
        trailingIcon={<ArrowRight className="size-3.5" aria-hidden="true" />}
        disabled={nextSpan === null}
        onClick={() => {
          if (nextSpan !== null) {
            selectSpan(nextSpan.id);
          }
        }}
      >
        Next
      </Button>
    </div>
  );

  return (
    <Drawer
      open
      onClose={() => selectSpan(null)}
      title={span.name}
      description={`${KIND_LABEL[span.kind]} · ${formatLatency(span.durationMs)}`}
      width="lg"
      headerActions={headerActions}
      footer={footer}
    >
      <div className="space-y-5">
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="neutral">{KIND_LABEL[span.kind]}</Badge>
            {model !== undefined ? <Badge variant="info">{model.displayName}</Badge> : null}
            {span.outcome.status === 'ERROR' ? (
              <Badge variant="circuit_open" mono>
                {span.outcome.errorCode}
              </Badge>
            ) : null}
          </div>
          <OutcomePanel outcome={span.outcome} />
        </section>

        <section>
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-secondary">
            Identity
          </h3>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
            <Field label="Span id" value={span.id} />
            <Field label="Parent span" value={span.parentSpanId ?? 'root'} />
            <Field label="Model" value={model?.displayName ?? span.modelId ?? 'n/a'} mono={false} />
            <Field label="Start offset" value={`+${formatLatency(startOffsetMs)}`} />
            <Field label="Duration" value={formatLatency(span.durationMs)} />
            <Field label="Total tokens" value={formatCompactNumber(totalTokens)} />
          </dl>
        </section>

        <section>
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-secondary">
            Token &amp; cost breakdown
          </h3>
          <div className="mt-2 rounded-md border border-hairline bg-surface-subtle/40 px-3 py-3">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <p className="text-xs uppercase tracking-[0.08em] text-ink-muted">Prompt</p>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-ink">
                  {formatCompactNumber(span.promptTokens)}
                </p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.08em] text-ink-muted">Completion</p>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-ink">
                  {formatCompactNumber(span.completionTokens)}
                </p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.08em] text-ink-muted">Cost</p>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-ink">
                  {formatCurrency(span.costUsd)}
                </p>
              </div>
            </div>
            <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
              <span
                className="h-full bg-accent transition-[width] duration-300 ease-out"
                style={{ width: `${promptPct}%` }}
                aria-hidden="true"
              />
              <span
                className="h-full bg-status-nominal-bar transition-[width] duration-300 ease-out"
                style={{ width: `${completionPct}%` }}
                aria-hidden="true"
              />
            </div>
            <p className="mt-2 flex items-center justify-between text-xs text-ink-muted">
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden="true" />
                Prompt
              </span>
              <span className="font-mono tabular-nums">
                {formatCompactNumber(span.promptTokens + span.completionTokens)} tokens total
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  className="size-1.5 rounded-[1px] bg-status-nominal-bar"
                  aria-hidden="true"
                />
                Completion
              </span>
            </p>
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-secondary">
              Metadata
            </h3>
            <Button
              variant="ghost"
              size="sm"
              leadingIcon={
                hasCopied ? (
                  <Check
                    className="omninode-check-pop size-3.5 text-status-nominal"
                    aria-hidden="true"
                  />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )
              }
              onClick={copyMetadata}
              disabled={metadataJson.length === 0}
            >
              {hasCopied ? 'Copied' : 'Copy JSON'}
            </Button>
          </div>
          {metadataJson.length === 0 ? (
            <p className="mt-2 text-xs text-ink-muted">No metadata recorded.</p>
          ) : (
            <pre className="mt-2 max-h-[280px] overflow-auto rounded-md border border-hairline bg-surface-subtle px-3 py-2.5 font-mono text-xs leading-relaxed text-ink-secondary">
              {metadataJson}
            </pre>
          )}
        </section>
      </div>
    </Drawer>
  );
}
