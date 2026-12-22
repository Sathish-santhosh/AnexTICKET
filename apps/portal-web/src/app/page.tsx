'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import PortalLoginPage from '@/app/login/page';
import { useAuth } from '@/lib/auth-context';
import { safeAppPath } from '@/lib/safe-path';

export default function PortalIndexPage() {
  const { user, loading, hintChecked, roleHint } = useAuth();
  const router = useRouter();

  const shouldGoDashboard = Boolean(user) || (loading && roleHint !== null);

  useEffect(() => {
    if (!loading && user) {
      const next = safeAppPath(new URLSearchParams(window.location.search).get('next'));
      router.replace(next ?? '/dashboard');
    }
  }, [loading, user, router]);

  // Never flash Login page before checking local session hint / refresh cookie
  if (!hintChecked || shouldGoDashboard) {
    return null;
  }

  return <PortalLoginPage />;
}
