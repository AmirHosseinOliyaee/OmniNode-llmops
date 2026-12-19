'use client';

import { useEffect } from 'react';
import type { RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  '[tabindex]',
].join(',');

/** Collects the visible, tabbable descendants of a container in DOM order. */
const getFocusableElements = (container: HTMLElement): readonly HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      element.tabIndex >= 0 &&
      element.getAttribute('aria-hidden') !== 'true' &&
      !element.hasAttribute('disabled') &&
      element.getClientRects().length > 0,
  );

/**
 * Keeps keyboard focus inside an open overlay.
 *
 * On activation it focuses the primary input (or `[data-autofocus]`, or the
 * first focusable descendant, or the container itself), traps `Tab` and
 * `Shift+Tab` inside the container and, on close or unmount, restores focus to
 * the element that was focused before the overlay opened.
 */
export function useFocusTrap<TElement extends HTMLElement>(
  active: boolean,
  containerRef: RefObject<TElement | null>,
): void {
  useEffect(() => {
    if (!active) {
      return undefined;
    }

    const container = containerRef.current;
    if (container === null) {
      return undefined;
    }

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusables = getFocusableElements(container);
    const initialTarget =
      container.querySelector<HTMLElement>('[data-autofocus]') ??
      focusables.find(
        (element) =>
          element instanceof HTMLInputElement ||
          element instanceof HTMLTextAreaElement ||
          element instanceof HTMLSelectElement,
      ) ??
      focusables[0] ??
      container;
    initialTarget.focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab') {
        return;
      }

      const items = getFocusableElements(container);
      if (items.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      const inside = current instanceof Node && container.contains(current);

      if (event.shiftKey) {
        if (!inside || current === first || current === container) {
          event.preventDefault();
          last.focus();
        }
        return;
      }

      if (!inside || current === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused !== null && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [active, containerRef]);
}
