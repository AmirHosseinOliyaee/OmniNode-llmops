import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

import { cn } from '@/lib/utils/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'icon';

const VARIANT_CLASS: Readonly<Record<ButtonVariant, string>> = {
  primary:
    'border-accent bg-accent text-canvas hover:border-accent-hover hover:bg-accent-hover shadow-[0_1px_2px_rgba(16,18,22,0.08)] dark:shadow-none',
  secondary:
    'border-hairline-strong bg-surface text-ink hover:bg-surface-subtle shadow-[0_1px_2px_rgba(16,18,22,0.04)] dark:shadow-none',
  outline:
    'border-hairline-strong bg-transparent text-ink-secondary hover:bg-surface-subtle hover:text-ink',
  ghost: 'border-transparent bg-transparent text-ink-secondary hover:bg-surface-subtle hover:text-ink',
  danger:
    'border-status-critical-border bg-status-critical-bg text-status-critical hover:border-status-critical hover:bg-status-critical/10',
};

const SIZE_CLASS: Readonly<Record<ButtonSize, string>> = {
  sm: 'h-7 gap-1.5 px-2.5 text-xs',
  md: 'h-8 gap-1.5 px-3 text-sm',
  icon: 'size-8 justify-center p-0',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /** Keyboard hint rendered as a `<kbd>` badge, e.g. `"⌘K"`. */
  readonly shortcut?: string;
  readonly leadingIcon?: ReactNode;
  readonly trailingIcon?: ReactNode;
  readonly ref?: Ref<HTMLButtonElement>;
}

/**
 * Precision Canvas action button: 1px hairline border, tactical hover fill and
 * an optional monospace keyboard shortcut hint.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  shortcut,
  leadingIcon,
  trailingIcon,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={cn(
        'inline-flex select-none items-center justify-center rounded-md border font-sans font-medium transition-all duration-150 active:scale-[0.98]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 focus-visible:ring-offset-1 focus-visible:ring-offset-surface',
        'disabled:pointer-events-none disabled:opacity-45',
        VARIANT_CLASS[variant],
        SIZE_CLASS[size],
        className,
      )}
    >
      {leadingIcon !== undefined ? <span className="shrink-0">{leadingIcon}</span> : null}
      {children !== undefined ? <span className="truncate">{children}</span> : null}
      {shortcut !== undefined ? (
        <kbd className="ml-1 rounded border border-hairline bg-surface-subtle px-1 py-px font-mono text-xs font-medium text-ink-muted">
          {shortcut}
        </kbd>
      ) : null}
      {trailingIcon !== undefined ? <span className="shrink-0">{trailingIcon}</span> : null}
    </button>
  );
}
