'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils/cn';

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

const PLACEMENT_CLASS: Readonly<Record<TooltipPlacement, string>> = {
  top: 'bottom-full left-1/2 mb-2 -translate-x-1/2',
  bottom: 'top-full left-1/2 mt-2 -translate-x-1/2',
  left: 'right-full top-1/2 mr-2 -translate-y-1/2',
  right: 'left-full top-1/2 ml-2 -translate-y-1/2',
};

export interface TooltipProps {
  readonly content: ReactNode;
  readonly children: ReactNode;
  readonly placement?: TooltipPlacement;
  /** Instant by default; a value in ms defers the reveal. */
  readonly delayMs?: number;
  readonly className?: string;
  readonly contentClassName?: string;
}

/**
 * Low-latency hover/focus tooltip. Uses no portal so it inherits the caller's
 * stacking context; place it inside a container that can afford overflow.
 */
export function Tooltip({
  content,
  children,
  placement = 'top',
  delayMs = 0,
  className,
  contentClassName,
}: TooltipProps) {
  const [isOpen, setIsOpen] = useState(false);
  const tooltipId = useId();
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const open = (): void => {
    if (delayMs <= 0) {
      setIsOpen(true);
      return;
    }
    timerRef.current = window.setTimeout(() => setIsOpen(true), delayMs);
  };

  const close = (): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setIsOpen(false);
  };

  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={open}
      onMouseLeave={close}
      onFocusCapture={open}
      onBlurCapture={close}
    >
      <span aria-describedby={isOpen ? tooltipId : undefined} className="inline-flex">
        {children}
      </span>
      {isOpen ? (
        <span
          id={tooltipId}
          role="tooltip"
          className={cn(
            'omninode-popover-in pointer-events-none absolute z-50 w-max max-w-[260px] rounded-md border border-hairline bg-surface px-2.5 py-1.5 font-sans text-xs leading-relaxed text-ink shadow-[0_4px_16px_rgba(16,18,22,0.08)] transition-opacity duration-150 dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]',
            PLACEMENT_CLASS[placement],
            contentClassName,
          )}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
