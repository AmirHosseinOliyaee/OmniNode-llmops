'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

import { cn } from '@/lib/utils/cn';

/** One option rendered inside the custom {@link Select} popover. */
export interface SelectOption<TValue extends string | number> {
  readonly value: TValue;
  readonly label: string;
  readonly description?: string;
  readonly badge?: string;
  readonly disabled?: boolean;
}

export interface SelectProps<TValue extends string | number> {
  readonly value: TValue;
  readonly onChange: (value: TValue) => void;
  readonly options: readonly SelectOption<TValue>[];
  readonly ariaLabel: string;
  readonly id?: string;
  readonly placeholder?: string;
  readonly align?: 'left' | 'right';
  readonly size?: 'sm' | 'md';
  readonly mono?: boolean;
  readonly fullWidth?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly buttonClassName?: string;
}

interface PopoverPosition {
  readonly top?: number;
  readonly bottom?: number;
  readonly left?: number;
  readonly right?: number;
  readonly minWidth: number;
  readonly maxWidth: number;
  readonly maxListHeight: number;
}

const VIEWPORT_MARGIN = 8;
const LISTBOX_MAX_HEIGHT = 240;
const BUTTON_KEY = 'button';

const findStepIndex = <TValue extends string | number>(
  options: readonly SelectOption<TValue>[],
  start: number,
  direction: 1 | -1,
): number => {
  const count = options.length;
  if (count === 0) {
    return -1;
  }
  for (let offset = 1; offset <= count; offset += 1) {
    const candidate = (((start + direction * offset) % count) + count) % count;
    if (options[candidate]?.disabled !== true) {
      return candidate;
    }
  }
  return -1;
};

/**
 * Accessible custom dropdown replacing native `<select>` across the app.
 *
 * Renders a Precision Canvas trigger button and an animated floating listbox
 * through a portal positioned against the trigger rect, so scrollable
 * containers such as modals never clip the open popover. Supports full
 * keyboard traversal (Arrow keys, Home/End, Enter, Escape, Tab), viewport-aware
 * flip placement, scroll/resize dismissal and click-outside dismissal.
 */
export function Select<TValue extends string | number>({
  value,
  onChange,
  options,
  ariaLabel,
  id,
  placeholder = 'Select…',
  align = 'left',
  size = 'sm',
  mono = false,
  fullWidth = false,
  disabled = false,
  className,
  buttonClassName,
}: SelectProps<TValue>) {
  const generatedId = useId();
  const listboxId = `${generatedId}-listbox`;
  const triggerId = id ?? `${generatedId}-trigger`;

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);

  const selectedIndex = useMemo(
    () => options.findIndex((option) => option.value === value),
    [options, value],
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const firstEnabledIndex = useMemo(
    () => options.findIndex((option) => option.disabled !== true),
    [options],
  );

  const computePosition = useCallback((): PopoverPosition | null => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect === undefined) {
      return null;
    }

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const maxWidth = Math.max(160, Math.min(320, viewportWidth - VIEWPORT_MARGIN * 2));
    const minWidth = Math.min(rect.width, maxWidth);
    const estimatedHeight = Math.min(options.length * 34 + 12, LISTBOX_MAX_HEIGHT + 12);
    const spaceBelow = viewportHeight - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const placement = spaceBelow < estimatedHeight && spaceAbove > spaceBelow ? 'up' : 'down';
    const availableHeight = placement === 'down' ? spaceBelow : spaceAbove;
    const maxListHeight = Math.max(80, Math.min(LISTBOX_MAX_HEIGHT, availableHeight - 8));

    const vertical: Pick<PopoverPosition, 'top' | 'bottom'> =
      placement === 'down'
        ? { top: rect.bottom + 4 }
        : { bottom: viewportHeight - rect.top + 4 };

    const horizontal: Pick<PopoverPosition, 'left' | 'right'> =
      align === 'right'
        ? { right: Math.max(VIEWPORT_MARGIN, viewportWidth - rect.right) }
        : {
            left: Math.min(
              Math.max(VIEWPORT_MARGIN, rect.left),
              Math.max(VIEWPORT_MARGIN, viewportWidth - VIEWPORT_MARGIN - maxWidth),
            ),
          };

    return { ...vertical, ...horizontal, minWidth, maxWidth, maxListHeight };
  }, [align, options.length]);

  const openMenu = useCallback(() => {
    if (disabled || options.length === 0) {
      return;
    }
    const nextPosition = computePosition();
    if (nextPosition !== null) {
      setPosition(nextPosition);
    }
    const selectedEnabled =
      selectedIndex >= 0 && options[selectedIndex]?.disabled !== true ? selectedIndex : -1;
    const initial = selectedEnabled >= 0 ? selectedEnabled : firstEnabledIndex;
    setActiveIndex(initial < 0 ? 0 : initial);
    setOpen(true);
  }, [computePosition, disabled, firstEnabledIndex, options, selectedIndex]);

  const commit = useCallback(
    (option: SelectOption<TValue> | undefined) => {
      if (option === undefined || option.disabled === true) {
        return;
      }
      setOpen(false);
      onChange(option.value);
      buttonRef.current?.focus();
    },
    [onChange],
  );

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const handlePointerDown = (event: MouseEvent | TouchEvent): void => {
      const target = event.target;
      if (target instanceof Node) {
        if (rootRef.current?.contains(target) === true) {
          return;
        }
        if (listboxRef.current?.contains(target) === true) {
          return;
        }
      }
      setOpen(false);
    };

    const handleScroll = (event: Event): void => {
      const target = event.target;
      if (target instanceof Node && listboxRef.current?.contains(target) === true) {
        return;
      }
      setOpen(false);
    };

    const handleResize = (): void => {
      setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (disabled) {
      return;
    }

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        if (!open) {
          openMenu();
          return;
        }
        const next = findStepIndex(options, activeIndex, 1);
        if (next >= 0) {
          setActiveIndex(next);
        }
        return;
      }
      case 'ArrowUp': {
        event.preventDefault();
        if (!open) {
          openMenu();
          return;
        }
        const previous = findStepIndex(options, activeIndex, -1);
        if (previous >= 0) {
          setActiveIndex(previous);
        }
        return;
      }
      case 'Home': {
        if (open) {
          event.preventDefault();
          setActiveIndex(firstEnabledIndex < 0 ? 0 : firstEnabledIndex);
        }
        return;
      }
      case 'End': {
        if (open) {
          event.preventDefault();
          const last = findStepIndex(options, 0, -1);
          if (last >= 0) {
            setActiveIndex(last);
          }
        }
        return;
      }
      case 'Enter':
      case ' ': {
        event.preventDefault();
        if (!open) {
          openMenu();
          return;
        }
        commit(options[activeIndex]);
        return;
      }
      case 'Escape': {
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
        }
        return;
      }
      case 'Tab': {
        if (open) {
          setOpen(false);
        }
        return;
      }
      default:
        return;
    }
  };

  const listboxStyle: CSSProperties | undefined =
    position === null
      ? undefined
      : {
          top: position.top,
          bottom: position.bottom,
          left: position.left,
          right: position.right,
          minWidth: position.minWidth,
          maxWidth: position.maxWidth,
        };

  return (
    <div
      ref={rootRef}
      className={cn('relative inline-flex', fullWidth && 'w-full', className)}
    >
      <button
        ref={buttonRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={
          open && activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined
        }
        disabled={disabled}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          'inline-flex items-center justify-between gap-2 rounded-md border border-hairline bg-surface text-left font-sans text-ink transition-all duration-150',
          'hover:border-hairline-strong focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/20',
          'disabled:pointer-events-none disabled:opacity-45',
          open && 'border-accent ring-2 ring-accent/20',
          size === 'sm' ? 'h-8 px-2 text-xs' : 'h-9 px-2.5 text-xs',
          fullWidth ? 'w-full' : 'min-w-[132px]',
          mono && 'font-mono tabular-nums',
          buttonClassName,
        )}
      >
        <span className={cn('truncate', selectedOption === undefined && 'text-ink-muted')}>
          {selectedOption === undefined ? placeholder : selectedOption.label}
        </span>
        <ChevronDown
          className={cn(
            'size-3.5 shrink-0 text-ink-muted transition-transform duration-150',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>

      {open && position !== null && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={listboxRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel}
              data-select-listbox={BUTTON_KEY}
              style={listboxStyle}
              className="omninode-popover-in fixed z-[70] w-max rounded-lg border border-hairline bg-surface p-1 shadow-[var(--elevation-popover)]"
            >
              <div
                className="space-y-0.5 overflow-y-auto"
                style={{ maxHeight: position.maxListHeight }}
              >
                {options.map((option, index) => {
                  const isSelected = option.value === value;
                  const isActive = index === activeIndex;
                  return (
                    <button
                      key={String(option.value)}
                      id={`${listboxId}-option-${index}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={option.disabled === true}
                      onMouseEnter={() => {
                        if (option.disabled !== true) {
                          setActiveIndex(index);
                        }
                      }}
                      onMouseDown={(event) => {
                        event.preventDefault();
                      }}
                      onClick={() => commit(option)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-sans text-xs transition-colors duration-100',
                        'disabled:pointer-events-none disabled:opacity-40',
                        isActive ? 'bg-surface-subtle text-ink' : 'text-ink-secondary',
                        isSelected && 'font-medium',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className={cn('truncate', mono && 'font-mono tabular-nums')}>
                            {option.label}
                          </span>
                          {option.badge !== undefined ? (
                            <span className="shrink-0 rounded border border-hairline bg-surface-subtle px-1 py-px text-xs font-medium uppercase tracking-[0.06em] text-ink-muted">
                              {option.badge}
                            </span>
                          ) : null}
                        </span>
                        {option.description !== undefined ? (
                          <span className="mt-0.5 block truncate text-xs font-normal text-ink-muted">
                            {option.description}
                          </span>
                        ) : null}
                      </span>
                      <Check
                        className={cn(
                          'size-3 shrink-0 text-accent transition-opacity duration-100',
                          isSelected ? 'opacity-100' : 'opacity-0',
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
