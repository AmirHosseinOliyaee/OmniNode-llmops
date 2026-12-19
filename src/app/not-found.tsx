import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight, Compass, FileQuestion } from 'lucide-react';

export const metadata: Metadata = {
  title: '404 — Page not found',
  description: 'The requested OmniNode LLMOps route does not exist.',
};

const NAV_TARGETS: readonly {
  readonly href: string;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    href: '/',
    label: 'Command Center',
    description: 'Live token burn, cost velocity and failover feed.',
  },
  {
    href: '/traces',
    label: 'Agent Traces',
    description: 'Span waterfalls, per-step cost and fallback timelines.',
  },
  {
    href: '/fleet',
    label: 'Provider Fleet',
    description: 'Credentials, quota ceilings and the 24-hour latency matrix.',
  },
  {
    href: '/routing',
    label: 'Fallback Routing',
    description: 'Policy triggers, chain topology and deterministic chaos.',
  },
];

/**
 * Editorial Precision Canvas 404 screen. Rendered inside the root layout for
 * any unmatched route; offers direct links to the four primary dashboards.
 */
export default function NotFound() {
  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-canvas px-6 py-12 text-ink">
      <div className="w-full max-w-2xl">
        <div className="flex items-center gap-2">
          <FileQuestion className="size-4 text-ink-muted" aria-hidden="true" />
          <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
            HTTP 404 · Not found
          </p>
        </div>

        <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-[-0.02em] text-ink">
          This route is not on the grid.
        </h1>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-ink-secondary">
          The address you opened does not match any OmniNode LLMOps surface. All telemetry stays
          in your local IndexedDB — pick a destination below to return to the command center.
        </p>

        <div className="mt-7 grid gap-px overflow-hidden rounded-lg border border-hairline bg-hairline sm:grid-cols-2">
          {NAV_TARGETS.map((target) => (
            <Link
              key={target.href}
              href={target.href}
              className="group flex min-w-0 flex-col gap-1 bg-surface p-4 transition-colors hover:bg-surface-subtle focus-visible:bg-surface-subtle"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-ink">{target.label}</span>
                <ArrowUpRight
                  className="size-3.5 text-ink-muted transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink"
                  aria-hidden="true"
                />
              </span>
              <span className="text-xs leading-relaxed text-ink-muted">
                {target.description}
              </span>
              <span className="mt-1 font-mono text-xs text-ink-muted">{target.href}</span>
            </Link>
          ))}
        </div>

        <p className="mt-6 flex items-center gap-1.5 text-xs text-ink-muted">
          <Compass className="size-3.5" aria-hidden="true" />
          Local-first · No account required · Data never leaves this browser
        </p>
      </div>
    </main>
  );
}
