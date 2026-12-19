'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/utils/cn';

export interface SwitchProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    'onChange' | 'role' | 'aria-checked' | 'type' | 'children'
  > {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  /** Optional visible label rendered beside the track. */
  readonly label?: ReactNode;
  /** Optional supporting text rendered under the label. */
  readonly description?: ReactNode;
  readonly align?: 'start' | 'end';
}

/**
 * Tactile editorial toggle switch: `role="switch"` with a cobalt track when
 * checked, quiet hairline track when off and a smooth 150ms thumb slide.
 */
export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  align = 'start',
  className,
  disabled,
  ...rest
}: SwitchProps) {
  const control = (
    <button
      {...rest}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 focus-visible:ring-offset-1 focus-visible:ring-offset-surface',
        'disabled:pointer-events-none disabled:opacity-45',
        checked ? 'border-accent bg-accent' : 'border-hairline-strong bg-surface-subtle',
        label === undefined && className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full shadow-[0_1px_2px_rgba(16,18,22,0.2)] transition-all duration-150',
          checked ? 'left-[18px] bg-white' : 'left-[2px] bg-ink-muted',
        )}
      />
    </button>
  );

  if (label === undefined) {
    return control;
  }

  return (
    <span
      className={cn(
        'inline-flex gap-2.5',
        align === 'end' ? 'flex-row-reverse items-start' : 'items-start',
        className,
      )}
    >
      {control}
      <span className="min-w-0">
        <span className="block text-xs font-medium leading-tight text-ink">{label}</span>
        {description !== undefined ? (
          <span className="mt-0.5 block text-xs leading-snug text-ink-muted">
            {description}
          </span>
        ) : null}
      </span>
    </span>
  );
}
