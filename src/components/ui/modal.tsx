'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils/cn';
import { useFocusTrap } from '@/lib/utils/focus-trap';

export interface ModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly description?: string;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
  readonly className?: string;
  /** Set to `false` to force an explicit choice (no backdrop / Escape dismissal). */
  readonly dismissible?: boolean;
}

/**
 * Accessible dialog primitive: backdrop dismiss, `Escape` to close, body scroll
 * lock, and `role="dialog"` with `aria-modal`.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
  dismissible = true,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(open, dialogRef);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && dismissible) {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, dismissible, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close dialog"
        tabIndex={-1}
        onClick={dismissible ? onClose : undefined}
        className={cn(
          'omninode-backdrop-in absolute inset-0 bg-ink/25 backdrop-blur-[2px] dark:bg-black/60',
          dismissible ? 'cursor-default' : 'cursor-not-allowed',
        )}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          'omninode-modal-in relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-xl border border-hairline bg-surface shadow-[0_16px_48px_rgba(16,18,22,0.16)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.6)]',
          className,
        )}
      >
        <div className="border-b border-hairline px-5 py-4">
          <h2 className="text-sm font-semibold tracking-[-0.02em] text-ink">{title}</h2>
          {description !== undefined ? (
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">{description}</p>
          ) : null}
        </div>

        {children !== undefined ? <div className="px-5 py-4">{children}</div> : null}

        <div className="flex items-center justify-end gap-2 border-t border-hairline bg-surface-subtle/60 px-5 py-3">
          {footer}
        </div>
      </div>
    </div>
  );
}
