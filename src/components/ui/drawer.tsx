'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils/cn';
import { useFocusTrap } from '@/lib/utils/focus-trap';

export type DrawerWidth = 'sm' | 'md' | 'lg';

const WIDTH_CLASS: Readonly<Record<DrawerWidth, string>> = {
  sm: 'w-full max-w-sm',
  md: 'w-full max-w-md',
  lg: 'w-full max-w-2xl',
};

export interface DrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly description?: string;
  readonly width?: DrawerWidth;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
  /** Rendered between the title block and the close button. */
  readonly headerActions?: ReactNode;
}

/**
 * Right-side slide-over panel with backdrop, `Escape` dismissal, a sticky
 * header and an independently scrollable body.
 */
export function Drawer({
  open,
  onClose,
  title,
  description,
  width = 'md',
  children,
  footer,
  headerActions,
}: DrawerProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  useFocusTrap(open, panelRef);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close panel"
        tabIndex={-1}
        onClick={onClose}
        className="omninode-backdrop-in absolute inset-0 cursor-default bg-ink/25 backdrop-blur-[2px] dark:bg-black/60"
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          'omninode-drawer-in relative z-10 flex h-full flex-col border-l border-hairline bg-surface shadow-[-16px_0_48px_rgba(16,18,22,0.12)] dark:shadow-[-24px_0_64px_rgba(0,0,0,0.55)]',
          WIDTH_CLASS[width],
        )}
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-hairline bg-surface/95 px-5 py-4 backdrop-blur">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold tracking-[-0.02em] text-ink">
              {title}
            </h2>
            {description !== undefined ? (
              <p className="mt-1 truncate text-xs text-ink-muted">{description}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close panel"
              className="inline-flex size-8 items-center justify-center rounded-md border border-transparent text-ink-muted transition-all duration-150 hover:border-hairline hover:bg-surface-subtle hover:text-ink active:scale-95"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer !== undefined ? (
          <footer className="border-t border-hairline bg-surface-subtle/60 px-5 py-3">{footer}</footer>
        ) : null}
      </aside>
    </div>
  );
}
