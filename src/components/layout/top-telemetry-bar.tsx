'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Menu,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sun,
  WifiOff,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';
import { Tooltip } from '@/components/ui/tooltip';
import { useTheme } from '@/components/layout/theme-provider';
import { cn } from '@/lib/utils/cn';
import { formatCompactNumber, formatCurrency } from '@/lib/utils/formatters';
import { useFleetStore } from '@/store/use-fleet-store';
import { useTelemetryStore } from '@/store/use-telemetry-store';

type SimulationSpeed = 1000 | 2500 | 5000;

const SPEED_OPTIONS: readonly { readonly value: SimulationSpeed; readonly label: string }[] = [
  { value: 1000, label: '1s' },
  { value: 2500, label: '2.5s' },
  { value: 5000, label: '5s' },
];

export interface TopTelemetryBarProps {
  readonly onOpenMobileNav: () => void;
  readonly onOpenCommandPalette: () => void;
}

interface TickerProps {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
}

function Ticker({ label, value, detail }: TickerProps) {
  return (
    <div className="hidden min-w-0 flex-col justify-center lg:flex">
      <span className="text-xs leading-4 text-ink-muted">{label}</span>
      <span className="flex items-baseline gap-1.5">
        <span className="font-mono text-sm font-medium tabular-nums leading-4 text-ink">
          {value}
        </span>
        <span className="font-mono text-xs tabular-nums text-ink-muted">{detail}</span>
      </span>
    </div>
  );
}

function Divider() {
  return <div className="hidden h-7 w-px bg-hairline lg:block" aria-hidden="true" />;
}

/**
 * Sticky global command bar: simulation transport controls, live token/cost
 * readouts, theme toggle, chaos alerting and the destructive reset flow.
 */
export function TopTelemetryBar({
  onOpenMobileNav,
  onOpenCommandPalette,
}: TopTelemetryBarProps) {
  const isSimulationRunning = useTelemetryStore((state) => state.isSimulationRunning);
  const simulationSpeedMs = useTelemetryStore((state) => state.simulationSpeedMs);
  const toggleSimulation = useTelemetryStore((state) => state.toggleSimulation);
  const setSimulationSpeed = useTelemetryStore((state) => state.setSimulationSpeed);
  const activeRpmTotal = useTelemetryStore((state) => state.activeRpmTotal);
  const activeTpmTotal = useTelemetryStore((state) => state.activeTpmTotal);
  const projectedMonthlyCostUsd = useTelemetryStore((state) => state.projectedMonthlyCostUsd);
  const resetDatabaseToSeed = useTelemetryStore((state) => state.resetDatabaseToSeed);
  const sampleCount = useTelemetryStore((state) => state.burnSeries.length);
  const chaosOutageVendors = useFleetStore((state) => state.chaosOutageVendors);
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();

  const [isResetOpen, setIsResetOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    const syncOnlineState = (): void => {
      setIsOnline(window.navigator.onLine);
    };

    syncOnlineState();
    window.addEventListener('online', syncOnlineState);
    window.addEventListener('offline', syncOnlineState);

    return () => {
      window.removeEventListener('online', syncOnlineState);
      window.removeEventListener('offline', syncOnlineState);
    };
  }, []);

  const handleReset = async (): Promise<void> => {
    setIsResetting(true);
    try {
      await resetDatabaseToSeed();
      setIsResetOpen(false);
      toast({
        title: 'Database reset to seed',
        description: 'Live buffer cleared and reseeded with the deterministic baseline',
        tone: 'nominal',
      });
    } catch (error: unknown) {
      console.error('[omninode] failed to reset database', error);
      toast({
        title: 'Reset failed',
        description: 'IndexedDB could not be reseeded. Try again.',
        tone: 'critical',
      });
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-hairline bg-surface/90 px-2.5 backdrop-blur-sm sm:gap-3 sm:px-4">
      <button
        type="button"
        onClick={onOpenMobileNav}
        aria-label="Open navigation"
        className="grid size-8 shrink-0 place-items-center rounded-md border border-hairline text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink md:hidden"
      >
        <Menu className="size-4" aria-hidden="true" />
      </button>

      <div className="flex shrink-0 items-center gap-2">
        <span
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-hairline bg-surface-subtle/70 px-2"
          aria-live="polite"
        >
          <span
            className={cn(
              'size-[5px] rounded-full',
              isSimulationRunning ? 'bg-status-nominal-bar' : 'bg-status-degraded-bar',
            )}
            aria-hidden="true"
          />
          <span className="text-xs font-medium text-ink-secondary">
            {isSimulationRunning ? 'Live' : 'Paused'}
          </span>
        </span>

        <Tooltip content={isSimulationRunning ? 'Pause tick generator' : 'Resume tick generator'}>
          <Button
            variant={isSimulationRunning ? 'secondary' : 'primary'}
            size="icon"
            onClick={toggleSimulation}
            aria-label={isSimulationRunning ? 'Pause simulation' : 'Resume simulation'}
            className="size-8"
          >
            {isSimulationRunning ? (
              <Pause className="size-3" aria-hidden="true" />
            ) : (
              <Play className="size-3" aria-hidden="true" />
            )}
          </Button>
        </Tooltip>

        <div
          className="hidden items-center gap-0.5 rounded-md border border-hairline bg-surface-subtle/70 p-0.5 sm:flex"
          role="group"
          aria-label="Simulation speed"
        >
          {SPEED_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setSimulationSpeed(option.value)}
              aria-pressed={simulationSpeedMs === option.value}
              className={cn(
                'rounded px-1.5 py-0.5 font-mono text-xs tabular-nums transition-colors duration-100',
                simulationSpeedMs === option.value
                  ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(16,18,22,0.06)] dark:shadow-none'
                  : 'text-ink-muted hover:text-ink-secondary',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <Divider />

      <div className="flex min-w-0 flex-1 items-center gap-4 overflow-hidden">
        <Ticker label="Active RPM" value={formatCompactNumber(activeRpmTotal)} detail="req/min" />
        <Divider />
        <Ticker label="Active TPM" value={formatCompactNumber(activeTpmTotal)} detail="tok/min" />
        <Divider />
        <Ticker
          label="Projected spend"
          value={formatCurrency(projectedMonthlyCostUsd)}
          detail="/mo"
        />
        <Divider />
        <span className="hidden font-mono text-xs tabular-nums text-ink-muted 2xl:inline">
          {sampleCount} samples
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {isOnline ? null : (
          <span
            role="status"
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-status-degraded-border bg-status-degraded-bg px-2 text-status-degraded"
          >
            <WifiOff className="size-3 shrink-0" aria-hidden="true" />
            <span className="hidden text-xs font-medium sm:inline">
              Offline — Local IndexedDB active
            </span>
            <span className="text-xs font-medium sm:hidden">Offline</span>
          </span>
        )}

        {chaosOutageVendors.size > 0 ? (
          <Link
            href="/routing"
            aria-label={`Chaos active on ${chaosOutageVendors.size} provider${chaosOutageVendors.size === 1 ? '' : 's'} — open routing`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-status-critical-border bg-status-critical-bg px-2 text-status-critical transition-colors hover:border-status-critical"
          >
            <AlertTriangle className="size-3" aria-hidden="true" />
            <span className="hidden text-xs font-medium sm:inline">Chaos active</span>
            <span className="font-mono text-xs tabular-nums">{chaosOutageVendors.size}</span>
          </Link>
        ) : null}

        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Search or run command"
          className="hidden h-8 items-center gap-2 rounded-md border border-hairline bg-surface-subtle/60 pl-2.5 pr-1.5 text-xs text-ink-muted transition-colors hover:border-hairline-strong hover:text-ink sm:inline-flex"
        >
          <Search className="size-3.5" aria-hidden="true" />
          <span className="pr-1">Search or run command…</span>
          <kbd className="rounded border border-hairline bg-surface px-1 py-px font-mono text-xs text-ink-muted">
            ⌘K
          </kbd>
        </button>

        <Tooltip content="Toggle theme" placement="bottom">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Alabaster Light' : 'Switch to Matte Carbon Dark'}
            className="size-8"
          >
            {theme === 'dark' ? (
              <Sun className="size-3.5" aria-hidden="true" />
            ) : (
              <Moon className="size-3.5" aria-hidden="true" />
            )}
          </Button>
        </Tooltip>

        <Tooltip content="Wipe IndexedDB and reseed the demo dataset" placement="bottom">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsResetOpen(true)}
            aria-label="Reset database to seed"
            className="size-8"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
          </Button>
        </Tooltip>
      </div>

      <Modal
        open={isResetOpen}
        onClose={() => {
          if (!isResetting) {
            setIsResetOpen(false);
          }
        }}
        dismissible={!isResetting}
        title="Reset local telemetry database"
        description="This wipes every key rotation, routing edit and simulated trace stored in IndexedDB, then reseeds the deterministic demo dataset."
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsResetOpen(false)}
              disabled={isResetting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                void handleReset();
              }}
              disabled={isResetting}
              leadingIcon={<RotateCcw className="size-3" aria-hidden="true" />}
            >
              {isResetting ? 'Reseeding…' : 'Reset database'}
            </Button>
          </>
        }
      >
        <div className="space-y-2.5">
          <p className="text-xs text-ink-secondary">
            Target:{' '}
            <span className="font-mono text-xs text-ink">OmniNodeLLMOpsDB_v1</span>
          </p>
          <div className="flex items-center gap-1.5">
            <Badge variant="circuit_open" dot>
              Destructive
            </Badge>
            <Badge variant="neutral">Local only</Badge>
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">
            The live tick buffer is cleared and the simulation continues from the seeded 60-minute
            baseline. Nothing leaves this browser.
          </p>
        </div>
      </Modal>
    </header>
  );
}
