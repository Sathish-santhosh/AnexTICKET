'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw, WifiOff } from 'lucide-react';
import PortalLoginPage from '@/app/login/page';
import { useAuth } from '@/lib/auth-context';
import { safeAppPath } from '@/lib/safe-path';

export default function PortalIndexPage() {
  const { user, loading, hintChecked, roleHint, sessionOffline, retrySession, logout } = useAuth();
  const router = useRouter();

  const shouldHoldSession = Boolean(user) || ((loading || sessionOffline) && roleHint !== null);

  useEffect(() => {
    if (!loading && user) {
      const next = safeAppPath(new URLSearchParams(window.location.search).get('next'));
      router.replace(next ?? '/dashboard');
    }
  }, [loading, user, router]);

  // Never flash Login page before checking local session hint / refresh cookie or during API outage
  if (!hintChecked) {
    return null;
  }

  if (!user && sessionOffline && roleHint !== null) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-canvas p-6">
        <div className="at-card w-full max-w-md space-y-4 p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-signalRed-50 text-brandRed">
            <WifiOff className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-ink-950">Connection to AnexTicket API paused</h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-500">
              Your session is still safe. We&apos;ll automatically reconnect once the API is back online.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={() => void retrySession()} className="btn-royal px-4 py-2 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Retry Connection
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                window.location.replace('/');
              }}
              className="btn-ghost px-4 py-2 text-xs"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (shouldHoldSession) {
    return null;
  }

  return <PortalLoginPage />;
}
