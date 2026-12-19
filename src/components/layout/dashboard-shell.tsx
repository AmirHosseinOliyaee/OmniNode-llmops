'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { AppSidebar } from '@/components/layout/app-sidebar';
import { CommandPalette } from '@/components/layout/command-palette';
import { TopTelemetryBar } from '@/components/layout/top-telemetry-bar';
import { ToastProvider } from '@/components/ui/toast';
import { useTelemetrySimulationEngine } from '@/lib/simulation/telemetry-engine';

export interface DashboardShellProps {
  readonly children: ReactNode;
}

/**
 * Client-side layout coordinator: owns the single telemetry engine mount, the
 * sidebar collapse state and the global `Cmd/Ctrl+K` palette binding.
 */
export function DashboardShell({ children }: DashboardShellProps) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);

  useTelemetrySimulationEngine();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsPaletteOpen((open) => !open);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <ToastProvider>
      <div className="flex min-h-screen w-full bg-canvas text-ink">
        <AppSidebar
          collapsed={isSidebarCollapsed}
          onToggleCollapsed={() => setIsSidebarCollapsed((collapsed) => !collapsed)}
          mobileOpen={isMobileNavOpen}
          onCloseMobile={() => setIsMobileNavOpen(false)}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopTelemetryBar
            onOpenMobileNav={() => setIsMobileNavOpen(true)}
            onOpenCommandPalette={() => setIsPaletteOpen(true)}
          />
          <main className="mx-auto w-full max-w-[1440px] min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-6">
            {children}
          </main>
        </div>

        <CommandPalette open={isPaletteOpen} onOpenChange={setIsPaletteOpen} />
      </div>
    </ToastProvider>
  );
}
