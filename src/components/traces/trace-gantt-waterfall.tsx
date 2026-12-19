'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Check, ChevronDown, Copy, ExternalLink } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import type { BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils/cn';
import {
  formatCompactNumber,
  formatCurrency,
  formatLatency,
  formatRelativeTime,
} from '@/lib/utils/formatters';
import { useFleetStore } from '@/store/use-fleet-store';
import { useTraceStore } from '@/store/use-trace-store';
import type { SpanId } from '@/types/common';
import type {
  AgentExecutionTrace,
  SpanKind,
  TraceOverallStatus,
  TraceSpan,
} from '@/types/traces';

/** Badge treatment for each overall trace status. */
export const TRACE_STATUS_VARIANT: Readonly<Record<TraceOverallStatus, BadgeVariant>> = {
  SUCCESS: 'nominal',
  PARTIAL_RECOVERY: 'degraded',
  FAILED: 'circuit_open',
};

/** Sentence-case label for each overall trace status. */
export const TRACE_STATUS_LABEL: Readonly<Record<TraceOverallStatus, string>> = {
  SUCCESS: 'Success',
  PARTIAL_RECOVERY: 'Partial recovery',
  FAILED: 'Failed',
};

const KIND_LABEL: Readonly<Record<SpanKind, string>> = {
  AGENT_PLANNER: 'Planner',
  LLM_CALL: 'LLM call',
  TOOL_EXECUTION: 'Tool',
  RETRIEVAL: 'Retrieval',
  FALLBACK_SWITCH: 'Fallback',
};

const KIND_BAR_CLASS: Readonly<Record<SpanKind, string>> = {
  AGENT_PLANNER: 'bg-status-neutral-bar/70',
  LLM_CALL: 'bg-accent',
  TOOL_EXECUTION: 'bg-accent/45',
  RETRIEVAL: 'bg-status-nominal-bar/75',
  FALLBACK_SWITCH: 'bg-status-degraded-bar',
};

const KIND_DOT_CLASS: Readonly<Record<SpanKind, string>> = {
  AGENT_PLANNER: 'bg-status-neutral-bar',
  LLM_CALL: 'bg-accent',
  TOOL_EXECUTION: 'bg-accent/60',
  RETRIEVAL: 'bg-status-nominal-bar',
  FALLBACK_SWITCH: 'bg-status-degraded-bar',
};

const RULER_TICKS: readonly number[] = [0, 25, 50, 75, 100];

/** Every bar stays at least this wide so sub-frame spans remain visible. */
const MIN_BAR_PCT = 1.2;

const INDENT_PX = 14;

interface SpanNode {
  readonly span: TraceSpan;
  readonly depth: number;
  readonly children: readonly SpanNode[];
}

const sortByStart = (left: TraceSpan, right: TraceSpan): number =>
  left.startTimeMs - right.startTimeMs || left.id.localeCompare(right.id);

/** Builds the parent-child span tree, promoting orphans to roots. */
function buildSpanTree(spans: readonly TraceSpan[]): readonly SpanNode[] {
  const knownIds = new Set<SpanId>(spans.map((span) => span.id));
  const childrenByParent = new Map<SpanId, TraceSpan[]>();
  const roots: TraceSpan[] = [];

  for (const span of spans) {
    const parentId = span.parentSpanId;
    if (parentId === null || !knownIds.has(parentId)) {
      roots.push(span);
      continue;
    }
    const siblings = childrenByParent.get(parentId);
    if (siblings === undefined) {
      childrenByParent.set(parentId, [span]);
    } else {
      siblings.push(span);
    }
  }

  const toNode = (span: TraceSpan, depth: number): SpanNode => ({
    span,
    depth,
    children: (childrenByParent.get(span.id) ?? [])
      .slice()
      .sort(sortByStart)
      .map((child) => toNode(child, depth + 1)),
  });

  return roots.slice().sort(sortByStart).map((span) => toNode(span, 0));
}

interface BarGeometry {
  readonly leftPct: number;
  readonly widthPct: number;
}

interface MetricProps {
  readonly label: string;
  readonly value: string;
}

function Metric({ label, value }: MetricProps) {
  return (
    <div className="min-w-0 px-3 py-2">
      <p className="text-xs uppercase tracking-[0.08em] text-ink-muted">{label}</p>
      <p className="mt-0.5 truncate font-mono text-sm tabular-nums text-ink">{value}</p>
    </div>
  );
}

interface WaterfallRowProps {
  readonly node: SpanNode;
  readonly isCollapsed: boolean;
  readonly isSelected: boolean;
  readonly geometry: BarGeometry;
  readonly modelLabel: string;
  readonly onToggle: (spanId: SpanId) => void;
  readonly onSelect: (spanId: SpanId) => void;
}

function WaterfallRow({
  node,
  isCollapsed,
  isSelected,
  geometry,
  modelLabel,
  onToggle,
  onSelect,
}: WaterfallRowProps) {
  const { span, depth, children } = node;
  const hasChildren = children.length > 0;
  const errorCode = span.outcome.status === 'ERROR' ? span.outcome.errorCode : null;
  const totalTokens = span.promptTokens + span.completionTokens;
  const barClass =
    span.outcome.status === 'ERROR' ? 'bg-status-critical-bar' : KIND_BAR_CLASS[span.kind];

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(span.id);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      onClick={() => onSelect(span.id)}
      onKeyDown={handleKeyDown}
      className={cn(
        'grid cursor-pointer grid-cols-1 border-b border-hairline transition-colors duration-100 last:border-b-0 sm:grid-cols-[minmax(260px,44%)_1fr]',
        isSelected ? 'bg-accent-soft/60' : 'hover:bg-surface-subtle/60',
      )}
    >
      <div
        className="relative flex min-w-0 items-start gap-1 py-2 pr-2.5"
        style={{ paddingLeft: 8 + depth * INDENT_PX }}
      >
        {depth > 0 ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 h-1/2 w-2 rounded-bl-[3px] border-b border-l border-hairline"
            style={{ left: 8 + (depth - 1) * INDENT_PX + 4 }}
          />
        ) : null}

        {hasChildren ? (
          <button
            type="button"
            aria-label={isCollapsed ? 'Expand span children' : 'Collapse span children'}
            aria-expanded={!isCollapsed}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(span.id);
            }}
            className="mt-[1px] grid size-4 shrink-0 place-items-center rounded-[3px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
          >
            <ChevronDown
              className={cn(
                'size-3 transition-transform duration-150',
                isCollapsed && '-rotate-90',
              )}
              aria-hidden="true"
            />
          </button>
        ) : (
          <span className="size-4 shrink-0" aria-hidden="true" />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn('size-1.5 shrink-0 rounded-[1px]', KIND_DOT_CLASS[span.kind])}
              aria-hidden="true"
            />
            <span className="truncate text-xs text-ink">{span.name}</span>
            <span className="hidden shrink-0 text-xs uppercase tracking-[0.06em] text-ink-muted lg:inline">
              {KIND_LABEL[span.kind]}
            </span>
            {errorCode !== null ? (
              <Badge variant="circuit_open" mono className="shrink-0 px-1 py-0 text-xs">
                {errorCode}
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 truncate font-mono text-xs tabular-nums text-ink-muted">
            {modelLabel} · {formatLatency(span.durationMs)} · {formatCompactNumber(totalTokens)} tok
            · {formatCurrency(span.costUsd)}
          </p>
        </div>
      </div>

      <div className="relative h-9">
        {RULER_TICKS.filter((tick) => tick > 0 && tick < 100).map((tick) => (
          <span
            key={tick}
            aria-hidden="true"
            className="absolute inset-y-0 border-l border-hairline"
            style={{ left: `${tick}%` }}
          />
        ))}
        <span
          title={`${span.name} · ${formatLatency(span.durationMs)}`}
          className={cn(
            'absolute top-1/2 h-3.5 -translate-y-1/2 rounded-[2px]',
            barClass,
            isSelected && 'ring-1 ring-inset ring-ink/20',
          )}
          style={{ left: `${geometry.leftPct}%`, width: `${geometry.widthPct}%` }}
        />
      </div>
    </div>
  );
}

const EMPTY_COLLAPSED_IDS: ReadonlySet<SpanId> = new Set<SpanId>();

export interface TraceGanttWaterfallProps {
  readonly trace: AgentExecutionTrace;
  readonly className?: string;
}

/**
 * Hierarchical execution waterfall: a collapsible span tree on the left and
 * normalised millisecond bars on the right, plus trace-level summary metrics.
 */
export function TraceGanttWaterfall({ trace, className }: TraceGanttWaterfallProps) {
  const models = useFleetStore((state) => state.models);
  const selectedSpanId = useTraceStore((state) => state.selectedSpanId);
  const selectSpan = useTraceStore((state) => state.selectSpan);
  const { toast } = useToast();
  const [collapseState, setCollapseState] = useState<{
    readonly traceId: string;
    readonly ids: ReadonlySet<SpanId>;
  }>(() => ({ traceId: trace.id, ids: EMPTY_COLLAPSED_IDS }));
  const collapsedIds = collapseState.traceId === trace.id ? collapseState.ids : EMPTY_COLLAPSED_IDS;
  const [hasCopied, setHasCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  const modelLabelFor = useCallback(
    (span: TraceSpan): string => {
      if (span.modelId === undefined) {
        return KIND_LABEL[span.kind];
      }
      const model = models.find((candidate) => candidate.id === span.modelId);
      return model?.displayName ?? span.modelId;
    },
    [models],
  );

  const tree = useMemo(() => buildSpanTree(trace.spans), [trace.spans]);

  const timeline = useMemo(() => {
    const start = Math.min(
      trace.startedAt,
      ...trace.spans.map((span) => span.startTimeMs),
    );
    const end = Math.max(
      trace.startedAt + trace.totalDurationMs,
      ...trace.spans.map((span) => span.startTimeMs + span.durationMs),
    );
    return { start, totalMs: Math.max(end - start, 1) };
  }, [trace.spans, trace.startedAt, trace.totalDurationMs]);

  const geometryFor = useCallback(
    (span: TraceSpan): BarGeometry => {
      const rawLeft = ((span.startTimeMs - timeline.start) / timeline.totalMs) * 100;
      const rawWidth = (span.durationMs / timeline.totalMs) * 100;
      const leftPct = Math.min(Math.max(rawLeft, 0), 100 - MIN_BAR_PCT);
      const widthPct = Math.min(Math.max(rawWidth, MIN_BAR_PCT), 100 - leftPct);
      return { leftPct, widthPct };
    },
    [timeline],
  );

  const visibleRows = useMemo(() => {
    const rows: SpanNode[] = [];
    const walk = (nodes: readonly SpanNode[]): void => {
      for (const node of nodes) {
        rows.push(node);
        if (!collapsedIds.has(node.span.id)) {
          walk(node.children);
        }
      }
    };
    walk(tree);
    return rows;
  }, [tree, collapsedIds]);

  const toggleCollapsed = useCallback(
    (spanId: SpanId) => {
      setCollapseState((current) => {
        const base = current.traceId === trace.id ? current.ids : EMPTY_COLLAPSED_IDS;
        const next = new Set(base);
        if (next.has(spanId)) {
          next.delete(spanId);
        } else {
          next.add(spanId);
        }
        return { traceId: trace.id, ids: next };
      });
    },
    [trace.id],
  );

  const copyDeepLink = useCallback(() => {
    if (typeof navigator === 'undefined' || navigator.clipboard === undefined) {
      toast({
        title: 'Copy unavailable',
        description: 'Clipboard access is blocked in this browser context.',
        tone: 'degraded',
      });
      return;
    }
    const url = `${window.location.origin}/traces/${trace.id}`;
    void navigator.clipboard
      .writeText(url)
      .then(() => {
        setHasCopied(true);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => setHasCopied(false), 1_600);
        toast({
          title: 'Deep link copied',
          description: `${trace.sessionName} · /traces/${trace.id}`,
          tone: 'neutral',
        });
      })
      .catch((error: unknown) => {
        console.error('[omninode] failed to copy trace deep link', error);
        toast({
          title: 'Copy failed',
          description: 'The trace deep link could not be copied to the clipboard.',
          tone: 'critical',
        });
      });
  }, [trace.id, trace.sessionName, toast]);

  return (
    <Card className={cn('flex flex-col', className)}>
      <div className="flex flex-col gap-3 border-b border-hairline px-4 py-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-sm font-semibold tracking-[-0.01em] text-ink">
              {trace.sessionName}
            </h2>
            <Badge variant={TRACE_STATUS_VARIANT[trace.overallStatus]} dot>
              {TRACE_STATUS_LABEL[trace.overallStatus]}
            </Badge>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
            <span className="text-ink-secondary">{trace.rootAgentName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-xs">{trace.id}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatRelativeTime(trace.startedAt)}</span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="secondary"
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
            onClick={copyDeepLink}
          >
            {hasCopied ? 'Copied' : 'Copy link'}
          </Button>
          <Link
            href={`/traces/${trace.id}`}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-hairline-strong bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink"
          >
            Open full view
            <ExternalLink className="size-3.5 text-ink-muted" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 divide-x divide-hairline border-b border-hairline bg-surface-subtle/40 sm:grid-cols-4">
        <Metric label="Duration" value={formatLatency(trace.totalDurationMs)} />
        <Metric label="Tokens" value={formatCompactNumber(trace.totalTokens)} />
        <Metric label="Cost" value={formatCurrency(trace.totalCostUsd)} />
        <Metric label="Fallbacks" value={String(trace.fallbackCount)} />
      </div>

      <div className="hidden border-b border-hairline bg-surface-subtle/25 sm:grid sm:grid-cols-[minmax(260px,44%)_1fr]">
        <p className="px-2.5 py-1.5 pl-3 text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
          Span hierarchy
        </p>
        <div className="relative h-7">
          {RULER_TICKS.map((tick) => (
            <span
              key={tick}
              className="absolute top-0 flex h-full items-center"
              style={{
                left: `${tick}%`,
                transform: tick === 0 ? undefined : tick === 100 ? 'translateX(-100%)' : 'translateX(-50%)',
              }}
            >
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                {formatLatency((timeline.totalMs * tick) / 100)}
              </span>
            </span>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {visibleRows.length === 0 ? (
          <p className="px-4 py-8 text-xs text-ink-muted">No spans recorded for this trace.</p>
        ) : (
          visibleRows.map((node) => (
            <WaterfallRow
              key={node.span.id}
              node={node}
              isCollapsed={collapsedIds.has(node.span.id)}
              isSelected={selectedSpanId === node.span.id}
              geometry={geometryFor(node.span)}
              modelLabel={modelLabelFor(node.span)}
              onToggle={toggleCollapsed}
              onSelect={selectSpan}
            />
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-2">
        <p className="text-xs tabular-nums text-ink-muted">
          {trace.spans.length} spans · {visibleRows.length} visible
        </p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden="true" />
            LLM call
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-[1px] bg-accent/60" aria-hidden="true" />
            Tool
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-[1px] bg-status-nominal-bar" aria-hidden="true" />
            Retrieval
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-[1px] bg-status-degraded-bar" aria-hidden="true" />
            Fallback
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-[1px] bg-status-critical-bar" aria-hidden="true" />
            Error
          </span>
        </p>
      </div>
    </Card>
  );
}
