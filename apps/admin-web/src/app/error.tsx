'use client';

import React from 'react';
import Link from 'next/link';
import { RefreshCw, ShieldAlert } from 'lucide-react';

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="glass-panel max-w-md p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-signalRed-50 text-signalRed-700">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-ink-950">Operations Console Error</h1>
        <p className="mt-2 text-xs leading-relaxed text-ink-600">
          {error.message || 'An unexpected error occurred while rendering this console view.'}
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <button type="button" onClick={reset} className="btn-royal px-4 py-2 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
          <Link href="/" className="btn-ghost px-4 py-2 text-xs">
            Return Home
          </Link>
        </div>
      </div>
    </div>
  );
}
