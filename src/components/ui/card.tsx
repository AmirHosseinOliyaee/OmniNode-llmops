import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/utils/cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Adds the subtle surface fill used by interactive cards. */
  readonly interactive?: boolean;
}

/** Precision Canvas surface container: crisp hairline, quiet elevation. */
export function Card({ className, interactive = false, ...rest }: CardProps) {
  return (
    <div
      {...rest}
      className={cn(
        'relative overflow-hidden rounded-lg border border-hairline bg-surface shadow-[0_1px_2px_rgba(16,18,22,0.04)] dark:shadow-none',
        interactive && 'transition-colors duration-150 hover:border-hairline-strong hover:bg-surface-subtle/60',
        className,
      )}
    />
  );
}

export interface CardHeaderProps extends HTMLAttributes<HTMLDivElement> {
  readonly actions?: ReactNode;
}

/** Header row: title block on the left, optional actions on the right. */
export function CardHeader({ className, actions, children, ...rest }: CardHeaderProps) {
  return (
    <div
      {...rest}
      className={cn(
        'flex items-start justify-between gap-3 border-b border-hairline px-4 py-3',
        className,
      )}
    >
      <div className="min-w-0">{children}</div>
      {actions !== undefined ? (
        <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
      ) : null}
    </div>
  );
}

export function CardTitle({ className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      {...rest}
      className={cn('truncate text-sm font-semibold tracking-[-0.01em] text-ink', className)}
    />
  );
}

export function CardDescription({ className, ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  return <p {...rest} className={cn('mt-0.5 truncate text-xs text-ink-muted', className)} />;
}

export function CardContent({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={cn('px-4 py-3.5', className)} />;
}

export function CardFooter({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      className={cn(
        'flex items-center justify-between gap-2 border-t border-hairline px-4 py-2.5',
        className,
      )}
    />
  );
}
