'use client';

import React, { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { resolveOpsPostLoginPath } from '@/lib/safe-path';

/*
 * "/" is both the sign-in page and the Command Center. This gate only decides which one to show,
 * so each visitor downloads one of them:
 *  - signed out: the login (server-rendered, paints from the first HTML response)
 *  - signed-in admin: the dashboard bundle (charts, maps, tables)
 * Before the split, signed-out visitors also parsed the whole dashboard (~0.8 s long task on mobile).
 */
const OpsLoginPage = dynamic(() => import('@/app/login/page'));
const CommandCenter = dynamic(() => import('@/components/command-center'));

export default function AdminIndexOrDashboardPage() {
  const { user, loading, hintChecked, roleHint, sessionOffline } = useAuth();
  const router = useRouter();

  const isAdminSession =
    user?.userType === 'ADMIN' || ((loading || sessionOffline) && roleHint === 'ADMIN');
  const isPartnerSession =
    user?.userType === 'PARTNER_USER' || ((loading || sessionOffline) && roleHint === 'PARTNER_USER');

  // After sign-in: go to ?next= (if allowed for this role) or the role's home
  useEffect(() => {
    if (loading || !user) return;
    const rawNext = new URLSearchParams(window.location.search).get('next');
    const dest = resolveOpsPostLoginPath(user.userType, rawNext);
    if (dest !== '/') {
      router.replace(dest);
    }
  }, [loading, user, router]);

  // Zero-flash SSR check (roleHint hydrated from HTTP cookie in layout.tsx)
  if (!hintChecked) return null;
  if (!isAdminSession && !isPartnerSession) return <OpsLoginPage />;
  // Partner users are sent to /partner by the effect above
  if (isPartnerSession) return null;
  return <CommandCenter />;
}
