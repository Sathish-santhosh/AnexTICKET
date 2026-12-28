'use client';

import { useCallback, useEffect, useState } from 'react';
import type { NotificationGroup } from '@/lib/notifications';

/** Per-browser preferences (no server column yet): alert categories, browser pop-ups, reduced motion. */
export interface UiPrefs {
  mutedGroups: NotificationGroup[];
  browserAlerts: boolean;
  reduceMotion: boolean;
}

const KEY = 'at_ui_prefs_v1';
const EVENT = 'at-ui-prefs';
const DEFAULTS: UiPrefs = { mutedGroups: [], browserAlerts: false, reduceMotion: false };

export function readUiPrefs(): UiPrefs {
  if (typeof window === 'undefined') return DEFAULTS;
  try {
    return { ...DEFAULTS, ...(JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Partial<UiPrefs>) };
  } catch {
    return DEFAULTS;
  }
}

/** Reduced motion: honours the OS setting via CSS, plus this manual switch. */
export function applyMotionPref(prefs: UiPrefs = readUiPrefs()) {
  document.documentElement.classList.toggle('reduce-motion', prefs.reduceMotion);
}

export function useUiPrefs() {
  const [prefs, setPrefs] = useState<UiPrefs>(DEFAULTS);

  useEffect(() => {
    const sync = () => setPrefs(readUiPrefs());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const update = useCallback((patch: Partial<UiPrefs>) => {
    const next = { ...readUiPrefs(), ...patch };
    window.localStorage.setItem(KEY, JSON.stringify(next));
    applyMotionPref(next);
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return { prefs, update };
}
