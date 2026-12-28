'use client';

import { type ReactNode, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

const noopSubscribe = () => () => {};

/**
 * Renders an overlay straight into <body>, so a transformed / animated ancestor in the page
 * can never become the containing block of a `position: fixed` modal. The modal then always
 * covers and centres on the whole screen (sidebar and header included), not just the page area.
 * Server render and hydration return nothing; a modal opened later renders in the same commit,
 * so refs inside it (e.g. autofocus on Close) are ready in the opener's effects.
 */
export function ModalPortal({ children }: { children: ReactNode }) {
  const isClient = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  return isClient ? createPortal(children, document.body) : null;
}
