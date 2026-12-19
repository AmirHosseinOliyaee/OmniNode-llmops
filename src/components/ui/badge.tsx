import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/utils/cn';
import type { HealthStatus } from '@/types/common';

/** Semantic colour treatment for a status pill. */
export type BadgeVariant =
  | 'nominal'
  | 'degraded'
  | 'throttled'
  | 'circuit_open'
  | 'neutral'
  | 'info';

const VARIANT_CLASS: Readonly<Record<BadgeVariant, string>> = {
  nominal: 'border-status-nominal-border bg-status-nominal-bg text-status-nominal',
  degraded: 'border-status-degraded-border bg-status-degraded-bg text-status-degraded',
  throttled: 'border-status-degraded-border bg-status-degraded-bg text-status-degraded',
  circuit_open: 'border-status-critical-border bg-status-critical-bg text-status-critical',
  neutral: 'border-status-neutral-border bg-status-neutral-bg text-status-neutral',
  info: 'border-accent/25 bg-accent-soft text-accent',
};

const DOT_CLASS: Readonly<Record<BadgeVariant, string>> = {
  nominal: 'bg-status-nominal-bar',
  degraded: 'bg-status-degraded-bar',
  throttled: 'bg-status-degraded-bar',
  circuit_open: 'bg-status-critical-bar',
  neutral: 'bg-status-neutral-bar',
  info: 'bg-accent',
};

/**
 * Maps a fleet health status onto the matching semantic badge variant.
 */
export function healthStatusToBadgeVariant(status: HealthStatus): BadgeVariant {
  switch (status) {
    case 'NOMINAL':
      return 'nominal';
    case 'DEGRADED':
      return 'degraded';
    case 'THROTTLED':
      return 'throttled';
    case 'CIRCUIT_OPEN':
      return 'circuit_open';
  }
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  readonly variant?: BadgeVariant;
  /** Renders a static (never pulsing) 5px leading status dot. */
  readonly dot?: boolean;
  /** Switches the label to the mono metric face — use only for counts or keys. */
  readonly mono?: boolean;
  readonly children?: ReactNode;
}

/**
 * Compact editorial status pill: 1px hairline, desaturated fill and a static
 * dot. Renders inline so it can sit inside table cells and list rows.
 */
export function Badge({
  variant = 'neutral',
  dot = false,
  mono = false,
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      {...rest}
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-[3px] text-xs font-medium leading-none tracking-[0.02em]',
        mono ? 'font-mono tabular-nums' : 'font-sans',
        VARIANT_CLASS[variant],
        className,
      )}
    >
      {dot ? (
        <span
          className={cn('size-[5px] shrink-0 rounded-full', DOT_CLASS[variant])}
          aria-hidden="true"
        />
      ) : null}
      {children}
    </span>
  );
}
