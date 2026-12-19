'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import PortalLoginPage from '@/app/login/page';
import { useAuth } from '@/lib/auth-context';

export default function PortalIndexPage() {
  const { user, loading, roleHint } = useAuth();
  const router = useRouter();

  const shouldGoDashboard = Boolean(user) || (loading && roleHint !== null);

  useEffect(() => {
    if (!loading && user) {
      router.replace('/dashboard');
    }
  }, [loading, user, router]);

  // Authenticated users go straight to /dashboard; unauthenticated users see Login right at /
  if (shouldGoDashboard) {
    return null;
  }

  return <PortalLoginPage />;
}
