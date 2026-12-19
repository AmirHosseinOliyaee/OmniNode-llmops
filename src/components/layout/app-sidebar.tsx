'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef } from 'react';
import type { ReactNode } from 'react';
import { ChevronLeft, Gauge, GitBranch, Server, Shuffle, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils/cn';
import { useFocusTrap } from '@/lib/utils/focus-trap';
import { useFleetStore } from '@/store/use-fleet-store';

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly caption: string;
  readonly icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { href: '/', label: 'Command Center', caption: 'Live burn', icon: Gauge },
  { href: '/traces', label: 'Agent Traces', caption: 'Span waterfall', icon: GitBranch },
  { href: '/fleet', label: 'Provider Fleet', caption: 'Keys & quota', icon: Server },
  { href: '/routing', label: 'Fallback Routing', caption: 'DAG & chaos', icon: Shuffle },
];

const isActiveRoute = (pathname: string, href: string): boolean =>
  href === '/' ? pathname === '/' : pathname.startsWith(href);

/** Monochrome geometric brand mark — four quadrants in ink. */
function BrandMark() {
  return (
    <span
      aria-hidden="true"
      className="grid size-7 shrink-0 grid-cols-2 gap-[3px] rounded-[6px] bg-ink p-[6px]"
    >
      <span className="rounded-[1px] bg-canvas" />
      <span className="rounded-[1px] bg-canvas/45" />
      <span className="rounded-[1px] bg-canvas/45" />
      <span className="rounded-[1px] bg-canvas" />
    </span>
  );
}

interface BrandHeaderProps {
  readonly collapsed: boolean;
}

function BrandHeader({ collapsed }: BrandHeaderProps) {
  return (
    <div
      className={cn(
        'flex h-14 shrink-0 items-center gap-2.5 border-b border-hairline px-3',
        collapsed && 'justify-center px-0',
      )}
    >
      <BrandMark />
      {collapsed ? null : (
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold tracking-tight text-ink">
            OmniNode
          </span>
          <span className="block truncate text-xs text-ink-muted">LLMOps</span>
        </span>
      )}
    </div>
  );
}

interface NavListProps {
  readonly collapsed: boolean;
  readonly onNavigate?: () => void;
}

function NavList({ collapsed, onNavigate }: NavListProps) {
  const pathname = usePathname();

  return (
    <nav className="flex flex-col gap-px p-2" aria-label="Primary">
      {NAV_ITEMS.map((item) => {
        const active = isActiveRoute(pathname, item.href);
        const Icon = item.icon;

        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors duration-100',
              collapsed && 'justify-center px-0 py-2',
              active
                ? 'bg-surface-subtle text-ink'
                : 'text-ink-secondary hover:bg-surface-subtle/70 hover:text-ink',
            )}
          >
            {active ? (
              <span
                aria-hidden="true"
                className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-accent"
              />
            ) : null}
            <Icon
              className={cn('size-4 shrink-0', active ? 'text-ink' : 'text-ink-muted')}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            {collapsed ? null : (
              <span className="min-w-0">
                <span className={cn('block truncate text-sm', active && 'font-medium')}>
                  {item.label}
                </span>
                <span className="block truncate text-xs text-ink-muted">{item.caption}</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

interface HealthStatProps {
  readonly label: string;
  readonly value: number;
  readonly dotClass: string;
  readonly valueClass: string;
}

function HealthStat({ label, value, dotClass, valueClass }: HealthStatProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 text-xs text-ink-muted">
        <span className={cn('size-[5px] rounded-full', dotClass)} aria-hidden="true" />
        {label}
      </span>
      <span className={cn('font-mono text-xs tabular-nums', valueClass)}>{value}</span>
    </div>
  );
}

interface FleetHealthFooterProps {
  readonly collapsed: boolean;
}

function FleetHealthFooter({ collapsed }: FleetHealthFooterProps) {
  const apiKeys = useFleetStore((state) => state.apiKeys);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);

  const nominalCount = apiKeys.filter((key) => key.status === 'NOMINAL').length;
  const degradedCount = apiKeys.filter(
    (key) => key.status === 'DEGRADED' || key.status === 'THROTTLED',
  ).length;
  const downCount = apiKeys.filter((key) => key.status === 'CIRCUIT_OPEN').length;

  if (collapsed) {
    return (
      <div className="mt-auto flex flex-col items-center gap-1 border-t border-hairline py-3">
        <span
          className={cn(
            'size-[5px] rounded-full',
            chaosOutageVendors.size > 0 ? 'bg-status-critical-bar' : 'bg-status-nominal-bar',
          )}
          title={`${nominalCount} nominal keys`}
          aria-hidden="true"
        />
        <span className="font-mono text-xs tabular-nums text-ink-muted">{nominalCount}</span>
      </div>
    );
  }

  return (
    <div className="mt-auto border-t border-hairline px-3 py-3">
      <p className="mb-2 flex items-center justify-between text-xs font-medium text-ink-secondary">
        <span>Fleet health</span>
        <span className="font-mono text-xs tabular-nums text-ink-muted">
          {apiKeys.length} keys
        </span>
      </p>
      <div className="space-y-1">
        <HealthStat
          label="Nominal"
          value={nominalCount}
          dotClass="bg-status-nominal-bar"
          valueClass="text-ink"
        />
        <HealthStat
          label="Degraded"
          value={degradedCount}
          dotClass={degradedCount > 0 ? 'bg-status-degraded-bar' : 'bg-status-neutral-bar/50'}
          valueClass={degradedCount > 0 ? 'text-status-degraded' : 'text-ink-muted'}
        />
        <HealthStat
          label="Down"
          value={downCount}
          dotClass={downCount > 0 ? 'bg-status-critical-bar' : 'bg-status-neutral-bar/50'}
          valueClass={downCount > 0 ? 'text-status-critical' : 'text-ink-muted'}
        />
      </div>
      <p className="mt-2.5 border-t border-hairline pt-2.5 text-xs text-ink-muted">
        {chaosOutageVendors.size > 0 ? (
          <span className="text-status-critical">
            Chaos injected · {Array.from(chaosOutageVendors).join(', ')}
          </span>
        ) : (
          'Chaos: none injected'
        )}
      </p>
    </div>
  );
}

export interface AppSidebarProps {
  readonly collapsed: boolean;
  readonly onToggleCollapsed: () => void;
  readonly mobileOpen: boolean;
  readonly onCloseMobile: () => void;
}

/**
 * Persistent navigation rail: a collapsible desktop column plus a full-height
 * mobile slide-over with the same links and fleet health footer.
 */
export function AppSidebar({
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}: AppSidebarProps) {
  const mobileNavRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(mobileOpen, mobileNavRef);

  const shell: ReactNode = (
    <>
      <BrandHeader collapsed={collapsed} />
      <NavList collapsed={collapsed} />
      <FleetHealthFooter collapsed={collapsed} />
    </>
  );

  return (
    <>
      <aside
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 flex-col border-r border-hairline bg-surface transition-[width] duration-150 md:flex',
          collapsed ? 'w-14' : 'w-60',
        )}
      >
        {shell}
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="flex h-9 shrink-0 items-center justify-center border-t border-hairline text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink"
        >
          <ChevronLeft
            className={cn(
              'size-3.5 transition-transform duration-150',
              collapsed && 'rotate-180',
            )}
            aria-hidden="true"
          />
        </button>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            tabIndex={-1}
            onClick={onCloseMobile}
            className="omninode-backdrop-in absolute inset-0 cursor-default bg-ink/25 backdrop-blur-[2px] dark:bg-black/60"
          />
          <div
            ref={mobileNavRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            tabIndex={-1}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                onCloseMobile();
              }
            }}
            className="relative z-10 flex h-full w-64 max-w-[85vw] flex-col border-r border-hairline bg-surface"
          >
            <div className="flex items-center justify-between border-b border-hairline pr-2">
              <div className="flex-1">
                <BrandHeader collapsed={false} />
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation"
                className="grid size-8 place-items-center rounded-md text-ink-muted hover:bg-surface-subtle hover:text-ink"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
            <NavList collapsed={false} onNavigate={onCloseMobile} />
            <FleetHealthFooter collapsed={false} />
          </div>
        </div>
      ) : null}
    </>
  );
}
