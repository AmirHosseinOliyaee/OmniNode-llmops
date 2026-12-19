'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  CornerDownLeft,
  Database,
  Gauge,
  GitBranch,
  Moon,
  Pause,
  Play,
  Server,
  Shuffle,
  Sun,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { useTheme } from '@/components/layout/theme-provider';
import { Badge } from '@/components/ui/badge';
import type { BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils/cn';
import { useFocusTrap } from '@/lib/utils/focus-trap';
import { VENDOR_LABEL } from '@/lib/utils/fleet-display';
import { useFleetStore } from '@/store/use-fleet-store';
import { useTelemetryStore } from '@/store/use-telemetry-store';
import type { ProviderVendor } from '@/types/fleet';

type PaletteGroup = 'Navigation' | 'Telemetry Controls' | 'Theme' | 'Chaos Fault Injection';

interface PaletteBadge {
  readonly label: string;
  readonly variant: BadgeVariant;
}

interface PaletteItem {
  readonly id: string;
  readonly group: PaletteGroup;
  readonly label: string;
  readonly hint: string;
  readonly icon: LucideIcon;
  readonly badge?: PaletteBadge;
  readonly keywords: string;
  readonly run: () => void;
}

const CHAOS_VENDORS: readonly ProviderVendor[] = [
  'openai',
  'anthropic',
  'deepseek',
  'google',
  'groq',
];

export interface CommandPaletteProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/**
 * Keyboard-first command palette: `Cmd/Ctrl+K` navigation, simulation transport
 * toggles and per-vendor chaos fault injection, with full arrow-key traversal.
 */
export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const isSimulationRunning = useTelemetryStore((state) => state.isSimulationRunning);
  const toggleSimulation = useTelemetryStore((state) => state.toggleSimulation);
  const resetDatabaseToSeed = useTelemetryStore((state) => state.resetDatabaseToSeed);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);
  const toggleVendorChaosOutage = useFleetStore((state) => state.toggleVendorChaosOutage);
  const { toast } = useToast();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  const [resetStage, setResetStage] = useState<'idle' | 'confirm'>('idle');
  const [isResetting, setIsResetting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelResetRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(open, dialogRef);

  if (wasOpen !== open) {
    setWasOpen(open);
    setQuery('');
    setActiveIndex(0);
    setResetStage('idle');
  }

  const confirmReset = useCallback((): void => {
    if (isResetting) {
      return;
    }
    setIsResetting(true);
    void resetDatabaseToSeed()
      .then(() => {
        toast({
          title: 'Database reset to seed',
          description: 'IndexedDB reseeded with deterministic demo data',
          tone: 'nominal',
        });
        setResetStage('idle');
        onOpenChange(false);
      })
      .catch((error: unknown) => {
        console.error('[omninode] failed to reset database from palette', error);
        toast({
          title: 'Reset failed',
          description: 'IndexedDB could not be reseeded. Try again.',
          tone: 'critical',
        });
      })
      .finally(() => {
        setIsResetting(false);
      });
  }, [isResetting, onOpenChange, resetDatabaseToSeed, toast]);

  const items = useMemo<readonly PaletteItem[]>(() => {
    const close = (): void => {
      onOpenChange(false);
    };

    const navigation: readonly PaletteItem[] = [
      {
        id: 'nav-command',
        group: 'Navigation',
        label: 'Command Center',
        hint: 'Token burn, cost velocity and saturation',
        icon: Gauge,
        keywords: 'home dashboard overview burn',
        run: () => {
          close();
          router.push('/');
        },
      },
      {
        id: 'nav-traces',
        group: 'Navigation',
        label: 'Agent Traces',
        hint: 'Span waterfall and recovery timeline',
        icon: GitBranch,
        keywords: 'trace span gantt agent',
        run: () => {
          close();
          router.push('/traces');
        },
      },
      {
        id: 'nav-fleet',
        group: 'Navigation',
        label: 'Provider Fleet',
        hint: 'API keys, quotas and latency heatmap',
        icon: Server,
        keywords: 'keys quota rotate providers',
        run: () => {
          close();
          router.push('/fleet');
        },
      },
      {
        id: 'nav-routing',
        group: 'Navigation',
        label: 'Fallback Routing',
        hint: 'Fallback DAG and trigger conditions',
        icon: Shuffle,
        keywords: 'fallback dag policy triggers',
        run: () => {
          close();
          router.push('/routing');
        },
      },
    ];

    const telemetry: readonly PaletteItem[] = [
      {
        id: 'telemetry-toggle',
        group: 'Telemetry Controls',
        label: isSimulationRunning ? 'Pause Simulation' : 'Resume Simulation',
        hint: 'Toggle the live telemetry tick generator',
        icon: isSimulationRunning ? Pause : Play,
        keywords: 'pause resume play stop simulation tick',
        run: () => {
          toggleSimulation();
          close();
        },
      },
      {
        id: 'telemetry-reset',
        group: 'Telemetry Controls',
        label: 'Reset Database to Seed',
        hint: 'Wipe IndexedDB and reseed deterministic demo data',
        icon: Database,
        badge: { label: 'Destructive', variant: 'degraded' },
        keywords: 'reset wipe seed database indexeddb',
        run: () => {
          setQuery('');
          setActiveIndex(0);
          setResetStage('confirm');
        },
      },
    ];

    const appearance: readonly PaletteItem[] = [
      {
        id: 'theme-toggle',
        group: 'Theme',
        label:
          theme === 'dark'
            ? 'Switch to Alabaster Light'
            : 'Switch to Matte Carbon Dark',
        hint: 'Toggle between the light and dark Precision Canvas palettes',
        icon: theme === 'dark' ? Sun : Moon,
        keywords: 'theme dark light appearance mode palette',
        run: () => {
          toggleTheme();
          close();
        },
      },
    ];

    const chaos: readonly PaletteItem[] = CHAOS_VENDORS.map((vendor) => {
      const isOutage = chaosOutageVendors.has(vendor);
      return {
        id: `chaos-${vendor}`,
        group: 'Chaos Fault Injection',
        label: `${isOutage ? 'Restore' : 'Inject outage'} · ${VENDOR_LABEL[vendor]}`,
        hint: isOutage
          ? 'Traffic currently rerouting to the fallback chain'
          : 'Force HTTP 429 across this vendor and watch failover',
        icon: Zap,
        badge: isOutage
          ? { label: 'Outage active', variant: 'circuit_open' }
          : { label: 'Nominal', variant: 'nominal' },
        keywords: `chaos outage fault ${vendor}`,
        run: () => {
          toggleVendorChaosOutage(vendor);
          close();
        },
      };
    });

    return [...navigation, ...telemetry, ...appearance, ...chaos];
  }, [
    chaosOutageVendors,
    isSimulationRunning,
    onOpenChange,
    router,
    theme,
    toggleSimulation,
    toggleTheme,
    toggleVendorChaosOutage,
  ]);

  const filteredItems = useMemo<readonly PaletteItem[]>(() => {
    const normalized = query.trim().toLowerCase();
    if (normalized.length === 0) {
      return items;
    }
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(normalized) ||
        item.hint.toLowerCase().includes(normalized) ||
        item.keywords.includes(normalized),
    );
  }, [items, query]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const focusTimer = window.setTimeout(() => {
      if (resetStage === 'confirm') {
        cancelResetRef.current?.focus();
      } else {
        inputRef.current?.focus();
      }
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
    };
  }, [open, resetStage]);

  const activeItemId = filteredItems[activeIndex]?.id;

  useEffect(() => {
    if (activeItemId === undefined) {
      return;
    }
    document.getElementById(`palette-option-${activeItemId}`)?.scrollIntoView({
      block: 'nearest',
    });
  }, [activeItemId]);

  if (!open) {
    return null;
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (resetStage === 'confirm') {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!isResetting) {
          setResetStage('idle');
        }
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        confirmReset();
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      onOpenChange(false);
      return;
    }

    if (filteredItems.length === 0) {
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % filteredItems.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + filteredItems.length) % filteredItems.length);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      filteredItems[activeIndex]?.run();
    }
  };

  let lastGroup: PaletteGroup | null = null;

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh]">
      <button
        type="button"
        aria-label="Close command palette"
        tabIndex={-1}
        onClick={() => onOpenChange(false)}
        className="omninode-backdrop-in absolute inset-0 cursor-default bg-ink/25 backdrop-blur-[2px] dark:bg-black/60"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="omninode-modal-in relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-hairline bg-surface shadow-[0_16px_48px_-12px_rgba(16,18,22,0.24)] dark:shadow-[0_16px_48px_-12px_rgba(0,0,0,0.7)]"
      >
        {resetStage === 'confirm' ? (
          <>
            <div className="border-b border-hairline px-4 py-4">
              <h2 className="text-sm font-semibold tracking-[-0.02em] text-ink">
                Reset local telemetry database?
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                This wipes every key rotation, routing edit and simulated trace stored in
                IndexedDB, then reseeds the deterministic demo dataset. Nothing leaves this
                browser.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 px-4 py-3">
              <Button
                ref={cancelResetRef}
                variant="ghost"
                size="sm"
                disabled={isResetting}
                onClick={() => setResetStage('idle')}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={isResetting}
                onClick={confirmReset}
              >
                {isResetting ? 'Reseeding…' : 'Reset database'}
              </Button>
            </div>
          </>
        ) : (
          <>
        <div className="flex items-center gap-2.5 border-b border-hairline px-3.5">
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search or run command…"
            aria-label="Search commands"
            className="h-11 flex-1 bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
          />
          <kbd className="rounded border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-ink-muted">
            esc
          </kbd>
        </div>

        <div className="max-h-[46vh] overflow-y-auto p-1.5">
          {filteredItems.length === 0 ? (
            <p className="px-2 py-8 text-center text-xs text-ink-muted">
              No matching command.
            </p>
          ) : (
            filteredItems.map((item, index) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              const Icon = item.icon;
              const isActive = index === activeIndex;

              return (
                <div key={item.id}>
                  {showGroup ? (
                    <p className="px-2 pb-1 pt-2.5 text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
                      {item.group}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    id={`palette-option-${item.id}`}
                    onClick={item.run}
                    onMouseEnter={() => setActiveIndex(index)}
                    aria-selected={isActive}
                    role="option"
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors duration-150',
                      isActive ? 'bg-surface-subtle' : 'hover:bg-surface-subtle/60',
                    )}
                  >
                    <Icon
                      className={cn(
                        'size-4 shrink-0',
                        isActive ? 'text-ink-secondary' : 'text-ink-muted',
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs text-ink">{item.label}</span>
                      <span className="block truncate text-xs text-ink-muted">
                        {item.hint}
                      </span>
                    </span>
                    {item.badge !== undefined ? (
                      <Badge variant={item.badge.variant}>{item.badge.label}</Badge>
                    ) : null}
                    {isActive ? (
                      <CornerDownLeft
                        className="size-3 shrink-0 text-ink-muted"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-hairline bg-surface-subtle/50 px-3.5 py-2 text-xs text-ink-muted">
          <span>↑↓ navigate</span>
          <span>↵ select</span>
          <span className="ml-auto font-mono tabular-nums">{filteredItems.length} actions</span>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
