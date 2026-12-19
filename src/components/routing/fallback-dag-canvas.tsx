'use client';

import { Fragment, useState } from 'react';
import type { DragEvent } from 'react';
import { ArrowDown, ArrowRight, ChevronLeft, ChevronRight, GripVertical, Shuffle } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils/cn';
import { formatCurrency } from '@/lib/utils/formatters';
import { VENDOR_LABEL } from '@/lib/utils/fleet-display';
import {
  orderedNodes,
  resolveNodeModel,
  resolveServingNode,
  ROLE_LABEL,
  summarizeTriggers,
} from '@/lib/utils/routing-display';
import { useFleetStore } from '@/store/use-fleet-store';
import { useRoutingStore } from '@/store/use-routing-store';
import type { PolicyId } from '@/types/common';
import type { FallbackRouteNode } from '@/types/routing';

const TIMEOUT_MIN_MS = 500;
const TIMEOUT_MAX_MS = 10_000;
const TIMEOUT_STEP_MS = 100;

/** Builds the ordered id list with `nodeId` shifted by one position. */
const shiftNode = (
  orderedIds: readonly string[],
  nodeId: string,
  direction: -1 | 1,
): readonly string[] | null => {
  const index = orderedIds.indexOf(nodeId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= orderedIds.length) {
    return null;
  }

  const next = [...orderedIds];
  const [moved] = next.splice(index, 1);
  if (moved === undefined) {
    return null;
  }
  next.splice(target, 0, moved);
  return next;
};

/** Moves `nodeId` onto the position currently held by `targetId`. */
const moveOnto = (
  orderedIds: readonly string[],
  nodeId: string,
  targetId: string,
): readonly string[] | null => {
  const from = orderedIds.indexOf(nodeId);
  const to = orderedIds.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) {
    return null;
  }

  const next = [...orderedIds];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) {
    return null;
  }
  next.splice(to, 0, moved);
  return next;
};

/**
 * Interactive fallback chain for the selected routing policy.
 *
 * Renders Primary → Secondary → Tertiary as a horizontal flow on desktop and a
 * vertical stack on small screens. Nodes can be reordered with native
 * drag-and-drop or with the accessible earlier/later buttons; both paths persist
 * the new tier order through the routing store, so roles recompute and Dexie
 * records the change. Each node shows its vendor health, an explicit outage flag
 * for injected faults, live per-million pricing and an inline timeout control.
 */
export function FallbackDagCanvas() {
  const policies = useRoutingStore((state) => state.policies);
  const selectedPolicyId = useRoutingStore((state) => state.selectedPolicyId);
  const reorderFallbackNodes = useRoutingStore((state) => state.reorderFallbackNodes);
  const updateNodeTimeout = useRoutingStore((state) => state.updateNodeTimeout);
  const models = useFleetStore((state) => state.models);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);
  const { toast } = useToast();

  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [pendingTimeouts, setPendingTimeouts] = useState<Readonly<Record<string, number>>>({});

  const policy =
    policies.find((candidate) => candidate.id === selectedPolicyId) ??
    policies.find((candidate) => candidate.isActive) ??
    policies[0];

  const nodes = policy === undefined ? [] : orderedNodes(policy.nodes);
  const servingNode =
    policy === undefined ? null : resolveServingNode(policy.nodes, models, chaosOutageVendors);
  const triggerSummary = summarizeTriggers(policy?.triggers ?? []);

  const commitOrder = (
    policyId: PolicyId,
    nextOrder: readonly string[] | null,
  ): void => {
    if (nextOrder === null) {
      return;
    }
    void reorderFallbackNodes(policyId, nextOrder).catch((error: unknown) => {
      console.error('[omninode] failed to reorder fallback nodes', error);
      toast({
        title: 'Reorder failed',
        description: 'The new fallback order could not be saved to IndexedDB. Try again.',
        tone: 'critical',
      });
    });
  };

  const handleMove = (policyId: PolicyId, nodeId: string, direction: -1 | 1): void => {
    commitOrder(
      policyId,
      shiftNode(
        nodes.map((node) => node.id),
        nodeId,
        direction,
      ),
    );
  };

  const handleDrop = (policyId: PolicyId, targetId: string): void => {
    const sourceId = draggedNodeId;
    setDraggedNodeId(null);
    setDropTargetId(null);
    if (sourceId === null || sourceId === targetId) {
      return;
    }
    commitOrder(
      policyId,
      moveOnto(
        nodes.map((node) => node.id),
        sourceId,
        targetId,
      ),
    );
  };

  const setDraftTimeout = (nodeId: string, value: number): void => {
    setPendingTimeouts((previous) => ({ ...previous, [nodeId]: value }));
  };

  const commitTimeout = (policyId: PolicyId, node: FallbackRouteNode): void => {
    const draft = pendingTimeouts[node.id];
    if (draft === undefined) {
      return;
    }
    if (draft !== node.timeoutMs) {
      void updateNodeTimeout(policyId, node.id, draft).catch((error: unknown) => {
        console.error('[omninode] failed to update node timeout', error);
        toast({
          title: 'Timeout update failed',
          description: 'The timeout could not be saved to IndexedDB. Try again.',
          tone: 'critical',
        });
      });
    }
    setPendingTimeouts((previous) => {
      const next = { ...previous };
      delete next[node.id];
      return next;
    });
  };

  return (
    <Card>
      <CardHeader
        actions={
          <>
            <Badge variant="neutral" mono>
              {nodes.length} nodes
            </Badge>
            <Badge variant={chaosOutageVendors.size > 0 ? 'degraded' : 'nominal'} dot>
              {chaosOutageVendors.size > 0 ? 'Failover armed' : 'Chain healthy'}
            </Badge>
          </>
        }
      >
        <CardTitle>Fallback Chain</CardTitle>
        <p className="mt-0.5 truncate text-xs text-ink-muted">
          {policy === undefined ? 'No routing policy loaded' : policy.name} · reorder to retier,
          drag or use the arrow controls
        </p>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md border border-hairline bg-surface-subtle/50 px-2.5 py-1.5 text-xs text-ink-muted">
          <span className="flex items-center gap-1.5">
            <Shuffle className="size-3 shrink-0" aria-hidden="true" />
            triggers
            <span className="font-mono tabular-nums text-ink-secondary">{triggerSummary}</span>
          </span>
          <span className="h-3 w-px bg-hairline" aria-hidden="true" />
          <span>
            serving node{' '}
            <span className="font-mono tabular-nums text-ink-secondary">
              {servingNode === null ? '—' : ROLE_LABEL[servingNode.role]}
            </span>
          </span>
          <span className="h-3 w-px bg-hairline" aria-hidden="true" />
          <span>
            injected outages{' '}
            <span className="font-mono tabular-nums text-ink-secondary">
              {chaosOutageVendors.size}
            </span>
          </span>
        </div>

        {policy === undefined || nodes.length === 0 ? (
          <p className="py-10 text-center text-xs text-ink-muted">
            Awaiting fallback policies from IndexedDB.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5 lg:flex-row lg:items-stretch lg:gap-0">
            {nodes.map((node, index) => {
              const model = resolveNodeModel(node, models);
              const isOutage = model !== undefined && chaosOutageVendors.has(model.vendor);
              const isServing = servingNode !== null && servingNode.id === node.id;
              const isDropTarget = dropTargetId === node.id && draggedNodeId !== node.id;
              const timeoutValue = pendingTimeouts[node.id] ?? node.timeoutMs;
              const roleLabel = ROLE_LABEL[node.role];
              const sliderId = `timeout-${policy.id}-${node.id}`;

              const handleDragStart = (event: DragEvent<HTMLElement>): void => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', node.id);
                setDraggedNodeId(node.id);
              };

              const handleDragOver = (event: DragEvent<HTMLElement>): void => {
                if (draggedNodeId === null || draggedNodeId === node.id) {
                  return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDropTargetId(node.id);
              };

              return (
                <Fragment key={node.id}>
                  <article
                    draggable
                    onDragStart={handleDragStart}
                    onDragEnd={() => {
                      setDraggedNodeId(null);
                      setDropTargetId(null);
                    }}
                    onDragOver={handleDragOver}
                    onDragLeave={() =>
                      setDropTargetId((current) => (current === node.id ? null : current))
                    }
                    onDrop={(event) => {
                      event.preventDefault();
                      handleDrop(policy.id, node.id);
                    }}
                    aria-label={`${roleLabel} node, ${model?.displayName ?? node.modelId}`}
                    className={cn(
                      'flex min-w-0 cursor-grab flex-col gap-2.5 rounded-md border bg-surface p-3 transition-all duration-150 active:cursor-grabbing lg:flex-1',
                      isServing ? 'border-accent/45 bg-accent-soft/40' : 'border-hairline',
                      isDropTarget &&
                        'border-dashed border-accent/60 bg-accent-soft/30 shadow-[0_2px_8px_rgba(16,18,22,0.06)] dark:shadow-none',
                      isOutage && 'bg-surface-subtle/70',
                      draggedNodeId === node.id &&
                        'scale-[0.99] border-accent/50 opacity-60 shadow-[0_4px_16px_rgba(16,18,22,0.08)] dark:shadow-none',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={isServing ? 'info' : 'neutral'} mono>
                          {roleLabel}
                        </Badge>
                        {isServing ? (
                          <Badge variant="info" dot>
                            Active route
                          </Badge>
                        ) : null}
                        {isOutage ? (
                          <Badge variant="circuit_open" dot>
                            Outage active — bypassed
                          </Badge>
                        ) : null}
                      </div>
                      <GripVertical
                        className="mt-0.5 size-3.5 shrink-0 cursor-grab text-ink-muted/60"
                        aria-hidden="true"
                      />
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold leading-tight tracking-[-0.01em] text-ink">
                        {model?.displayName ?? node.modelId}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-muted">
                        <span className="truncate">
                          {model === undefined ? 'unmapped vendor' : VENDOR_LABEL[model.vendor]}
                        </span>
                        <span className="h-2.5 w-px bg-hairline" aria-hidden="true" />
                        <span className="font-mono tabular-nums">{node.maxRetries} retries</span>
                        <span className="h-2.5 w-px bg-hairline" aria-hidden="true" />
                        <span className="font-mono tabular-nums">{node.weightPct}% weight</span>
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded border border-hairline bg-surface-subtle/60 px-2 py-1">
                      <span className="text-xs uppercase tracking-[0.07em] text-ink-muted">
                        per 1M
                      </span>
                      <span className="font-mono text-xs tabular-nums text-ink-secondary">
                        {model === undefined ? (
                          '—'
                        ) : (
                          <>
                            in {formatCurrency(model.inputCostPerMillion)}
                            <span className="text-ink-muted"> · </span>
                            out {formatCurrency(model.outputCostPerMillion)}
                          </>
                        )}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={sliderId}
                          className="text-xs uppercase tracking-[0.07em] text-ink-muted"
                        >
                          Timeout
                        </label>
                        <span className="font-mono text-xs tabular-nums text-ink">
                          {timeoutValue.toLocaleString('en-US')}ms
                        </span>
                      </div>
                      <input
                        id={sliderId}
                        type="range"
                        min={TIMEOUT_MIN_MS}
                        max={TIMEOUT_MAX_MS}
                        step={TIMEOUT_STEP_MS}
                        value={timeoutValue}
                        aria-valuetext={`${timeoutValue} milliseconds`}
                        onChange={(event) => setDraftTimeout(node.id, Number(event.target.value))}
                        onPointerUp={() => commitTimeout(policy.id, node)}
                        onKeyUp={() => commitTimeout(policy.id, node)}
                        onBlur={() => commitTimeout(policy.id, node)}
                        className="omninode-range w-full"
                      />
                    </div>

                    <div className="mt-auto flex items-center justify-between gap-1 border-t border-hairline pt-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={index === 0}
                        onClick={() => handleMove(policy.id, node.id, -1)}
                        aria-label={`Move ${roleLabel.toLowerCase()} node earlier in the chain`}
                      >
                        <ChevronLeft className="size-3.5" aria-hidden="true" />
                        Earlier
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={index === nodes.length - 1}
                        onClick={() => handleMove(policy.id, node.id, 1)}
                        aria-label={`Move ${roleLabel.toLowerCase()} node later in the chain`}
                      >
                        Later
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </article>

                  {index < nodes.length - 1 ? (
                    <div
                      className="flex flex-col items-center justify-center gap-1 px-1 py-0.5 lg:w-24 lg:px-0"
                      aria-hidden="true"
                    >
                      <span className="font-mono text-xs uppercase tracking-[0.04em] text-ink-muted">
                        {triggerSummary}
                      </span>
                      <div className="flex items-center gap-1">
                        <span className="hidden h-px w-5 bg-hairline-strong lg:block" />
                        <ArrowRight className="hidden size-3 text-ink-muted lg:block" />
                        <ArrowDown className="size-3 text-ink-muted lg:hidden" />
                        <span className="hidden h-px w-5 bg-hairline-strong lg:block" />
                      </div>
                    </div>
                  ) : null}
                </Fragment>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
