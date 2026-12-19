'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { AlertTriangle, ArrowLeft, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';

export interface ErrorBoundaryProps {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}

/**
 * Route-segment error boundary. Logs the failure to the developer console in
 * development only and presents a restrained recovery panel to the operator.
 */
export default function RouteError({ error, reset }: ErrorBoundaryProps) {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      console.error('[omninode] route segment crashed', error);
    }
  }, [error]);

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-canvas px-6 py-12 text-ink">
      <div className="w-full max-w-md rounded-lg border border-hairline bg-surface p-6 shadow-[var(--elevation-card)]">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-md border border-status-critical-border bg-status-critical-bg text-status-critical">
            <AlertTriangle className="size-3.5" aria-hidden="true" />
          </span>
          <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
            Runtime error
          </p>
        </div>

        <h1 className="mt-4 text-lg font-semibold leading-tight tracking-[-0.02em] text-ink">
          This view stopped responding.
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
          A component crashed while rendering. Your IndexedDB data is untouched. Try the view
          again, or return to the Command Center.
        </p>

        {error.digest === undefined ? null : (
          <p className="mt-3 font-mono text-xs text-ink-muted">
            reference: {error.digest}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="md"
            onClick={reset}
            leadingIcon={<RotateCcw className="size-3.5" aria-hidden="true" />}
          >
            Try Again
          </Button>
          <Link
            href="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-hairline-strong hover:text-ink"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Back to Command Center
          </Link>
        </div>
      </div>
    </main>
  );
}
