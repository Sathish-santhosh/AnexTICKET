'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Loader2, ShieldCheck, Smartphone } from 'lucide-react';

/**
 * Landing page for the "Start onboarding" button in the engineer welcome email.
 *
 * - Phone with the AnexSECURE engineer app installed: the OS opens the app before this page
 *   loads (Android App Links / iOS Universal Links, see /.well-known/*).
 * - Android browser without App Links: tries the app through an intent URL; Chrome falls back
 *   to the sign-in page when the app is not installed.
 * - Everything else goes straight to the sign-in page with the login ID filled in.
 */
const APP_SCHEME = process.env.NEXT_PUBLIC_ENGINEER_APP_SCHEME ?? '';
const ANDROID_PACKAGE = process.env.NEXT_PUBLIC_ENGINEER_APP_ANDROID_PACKAGE ?? '';

function cleanLogin(raw: string | null): string {
  const v = (raw ?? '').trim();
  // Only an email or a phone number is passed on to the sign-in form
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || /^\+?\d{10,13}$/.test(v) ? v : '';
}

function WelcomeRedirect() {
  const params = useSearchParams();
  const login = cleanLogin(params.get('login'));
  const loginPath = useMemo(() => `/login${login ? `?login=${encodeURIComponent(login)}` : ''}`, [login]);
  const appLink = APP_SCHEME ? `${APP_SCHEME}://login${login ? `?login=${encodeURIComponent(login)}` : ''}` : '';
  const [showChoices, setShowChoices] = useState(false);

  useEffect(() => {
    const isAndroid = /Android/i.test(navigator.userAgent);
    if (isAndroid && APP_SCHEME && ANDROID_PACKAGE) {
      const fallback = encodeURIComponent(`${window.location.origin}${loginPath}`);
      const query = login ? `?login=${encodeURIComponent(login)}` : '';
      window.location.replace(
        `intent://login${query}#Intent;scheme=${APP_SCHEME};package=${ANDROID_PACKAGE};S.browser_fallback_url=${fallback};end`,
      );
      // If nothing happened (older browsers), offer the choices instead of waiting forever
      const t = window.setTimeout(() => setShowChoices(true), 2500);
      return () => window.clearTimeout(t);
    }
    window.location.replace(loginPath);
    return undefined;
  }, [login, loginPath]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="glass-panel w-full max-w-sm space-y-4 p-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-50 text-navy-900">
          <ShieldCheck className="h-6 w-6" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-base font-bold text-ink-950">Welcome to AnexSECURE</h1>
          <p className="mt-1 text-xs leading-relaxed text-ink-500">
            {showChoices ? 'Choose where to sign in.' : 'Opening the sign-in page…'}
          </p>
        </div>
        {!showChoices && <Loader2 className="mx-auto h-5 w-5 animate-spin text-navy-900" aria-hidden="true" />}
        <div className="flex flex-col gap-2">
          {showChoices && appLink && (
            <a href={appLink} className="btn-royal justify-center text-xs">
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> Open the AnexSECURE app
            </a>
          )}
          <Link href={loginPath} className={`${showChoices ? 'btn-ghost' : 'text-xs font-semibold text-navy-900 underline'} justify-center`}>
            Continue in the browser
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function EngineerWelcomePage() {
  return (
    <Suspense fallback={null}>
      <WelcomeRedirect />
    </Suspense>
  );
}
