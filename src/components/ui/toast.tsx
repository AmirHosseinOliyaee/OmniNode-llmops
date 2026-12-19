'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils/cn';

export type ToastTone = 'neutral' | 'nominal' | 'degraded' | 'critical';

export interface ToastInput {
  readonly title: string;
  readonly description?: string;
  readonly tone?: ToastTone;
}

export interface ToastContextValue {
  readonly toast: (input: ToastInput) => void;
}

interface ToastRecord {
  readonly id: number;
  readonly title: string;
  readonly description?: string;
  readonly tone: ToastTone;
}

const MAX_VISIBLE_TOASTS = 3;
const TOAST_DURATION_MS = 3_200;

const TONE_BAR: Readonly<Record<ToastTone, string>> = {
  neutral: 'bg-status-neutral-bar',
  nominal: 'bg-status-nominal-bar',
  degraded: 'bg-status-degraded-bar',
  critical: 'bg-status-critical-bar',
};

const ToastContext = createContext<ToastContextValue | null>(null);

/** Returns the toast dispatcher; must be called inside a `ToastProvider`. */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (context === null) {
    throw new Error('useToast must be called inside a ToastProvider.');
  }
  return context;
}

export interface ToastProviderProps {
  readonly children: ReactNode;
}

/**
 * Lightweight enterprise toast system: up to three stacked Precision Canvas
 * cards in the bottom-right corner with a semantic indicator bar, close button
 * and 3.2s auto-dismiss.
 */
export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<readonly ToastRecord[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number): void => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback((input: ToastInput): void => {
    const id = nextIdRef.current;
    nextIdRef.current += 1;
    const record: ToastRecord = {
      id,
      title: input.title,
      description: input.description,
      tone: input.tone ?? 'neutral',
    };
    setToasts((current) => [...current, record].slice(-MAX_VISIBLE_TOASTS));

    const timer = window.setTimeout(() => {
      timersRef.current.delete(id);
      setToasts((current) => current.filter((item) => item.id !== id));
    }, TOAST_DURATION_MS);
    timersRef.current.set(id, timer);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[320px] max-w-[calc(100vw-2rem)] flex-col gap-2"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role="status"
            className="omninode-toast-in pointer-events-auto flex items-stretch gap-0 overflow-hidden rounded-lg border border-hairline bg-surface shadow-[var(--elevation-popover)]"
          >
            <span
              className={cn('w-[3px] shrink-0', TONE_BAR[item.tone])}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 px-3 py-2.5">
              <p className="text-xs font-medium leading-snug text-ink">{item.title}</p>
              {item.description !== undefined ? (
                <p className="mt-0.5 break-words text-xs leading-relaxed text-ink-muted">
                  {item.description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Dismiss notification"
              className="my-2 mr-2 grid size-5 shrink-0 place-items-center rounded-[4px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
