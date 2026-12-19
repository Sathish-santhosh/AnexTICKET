'use client';

import { useEffect } from 'react';

const GUARD_ROOT_KEY = '__atRootGuard';
const GUARD_CHILD_KEY = '__atChildGuard';
const SKIP_DUPLICATE_KEY = '__atRootGuardBelow';

/**
 * Call immediately before navigating away from a guarded route (e.g. /login -> /dashboard)
 * so the destination page reuses the existing `/` entry beneath it instead of pushing a second one.
 */
export function preserveRootGuardOnNavigate(): void {
  if (typeof window === 'undefined') return;
  const currentState = (window.history.state as Record<string, unknown> | null) ?? {};
  if (currentState[GUARD_CHILD_KEY]) {
    window.sessionStorage.setItem(SKIP_DUPLICATE_KEY, '1');
  }
}

/**
 * Two-step Back behavior for entry/dashboard routes:
 *  - 1st Back: changes the browser URL bar to `/` while keeping the current view mounted.
 *  - 2nd Back: leaves the page normally via browser history.
 *
 * Uses History.prototype methods so Next.js App Router does not intercept the URL rewrite
 * or trigger an unwanted route unmount / redirect loop.
 */
export function useRootBackGuard(enabled = true): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (window.location.pathname === '/') return;

    const currentState = (window.history.state as Record<string, unknown> | null) ?? {};
    const skipPush = window.sessionStorage.getItem(SKIP_DUPLICATE_KEY) === '1';

    if (skipPush) {
      window.sessionStorage.removeItem(SKIP_DUPLICATE_KEY);
      // Tag current slot as the guarded child so React Strict Mode remount also skips pushing
      History.prototype.replaceState.call(
        window.history,
        { ...currentState, [GUARD_ROOT_KEY]: false, [GUARD_CHILD_KEY]: true },
        '',
        currentPath,
      );
    } else if (!currentState[GUARD_CHILD_KEY]) {
      const nativeReplace = History.prototype.replaceState;
      const nativePush = History.prototype.pushState;

      nativeReplace.call(
        window.history,
        { ...currentState, [GUARD_ROOT_KEY]: true, [GUARD_CHILD_KEY]: false },
        '',
        '/',
      );
      nativePush.call(
        window.history,
        { ...currentState, [GUARD_ROOT_KEY]: false, [GUARD_CHILD_KEY]: true },
        '',
        currentPath,
      );
    }

    const onPopState = (event: PopStateEvent) => {
      const state = event.state as Record<string, unknown> | null;
      if (state?.[GUARD_ROOT_KEY] || state?.[GUARD_CHILD_KEY]) {
        event.stopImmediatePropagation();
      }
    };

    window.addEventListener('popstate', onPopState, true);
    return () => {
      window.removeEventListener('popstate', onPopState, true);
    };
  }, [enabled]);
}
