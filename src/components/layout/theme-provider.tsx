'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

export type Theme = 'light' | 'dark';

/** localStorage key shared with the pre-paint theme bootstrap script. */
export const THEME_STORAGE_KEY = 'omninode-theme';

interface ThemeContextValue {
  readonly theme: Theme;
  readonly setTheme: (theme: Theme) => void;
  readonly toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const applyThemeClass = (theme: Theme): void => {
  document.documentElement.classList.toggle('dark', theme === 'dark');
};

const listeners = new Set<() => void>();

const notifyThemeListeners = (): void => {
  listeners.forEach((listener) => listener());
};

const subscribeToTheme = (listener: () => void): (() => void) => {
  listeners.add(listener);
  window.addEventListener('storage', listener);

  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
};

const getThemeSnapshot = (): Theme => {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch (error: unknown) {
    console.error('[omninode] unable to read the stored theme preference', error);
    return 'light';
  }
};

const getServerThemeSnapshot = (): Theme => 'light';

export interface ThemeProviderProps {
  readonly children: ReactNode;
}

/**
 * Dual-theme coordinator for Precision Canvas. Defaults to Alabaster Light,
 * persists the choice in localStorage and toggles the `dark` class on <html>.
 */
export function ThemeProvider({ children }: ThemeProviderProps) {
  const theme = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getServerThemeSnapshot);

  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  const setTheme = useCallback((next: Theme): void => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch (error: unknown) {
      console.error('[omninode] unable to persist the theme preference', error);
    }

    applyThemeClass(next);
    notifyThemeListeners();
  }, []);

  const toggleTheme = useCallback((): void => {
    setTheme(getThemeSnapshot() === 'dark' ? 'light' : 'dark');
  }, [setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Reads the active Precision Canvas theme. Must be used inside <ThemeProvider>. */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);

  if (context === null) {
    throw new Error('useTheme must be used inside <ThemeProvider>');
  }

  return context;
}
