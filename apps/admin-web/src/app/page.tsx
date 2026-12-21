'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import OpsLoginPage from '@/app/login/page';
import { useAuth } from '@/lib/auth-context';

export default function AdminIndexPage() {
  const { user, loading, hintChecked, roleHint } = useAuth();
  const router = useRouter();

  const shouldGoDashboard = Boolean(user) || (loading && roleHint !== null);

  useEffect(() => {
    if (!loading && user) {
      router.replace('/dashboard');
    }
  }, [loading, user, router]);

  // Never flash Login page before checking local session hint / refresh cookie
  if (!hintChecked || shouldGoDashboard) {
    return null;
  }

  return <OpsLoginPage />;
}
