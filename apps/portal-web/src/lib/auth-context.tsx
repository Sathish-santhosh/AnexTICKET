'use client';

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthUserProfile } from '@anexticket/shared';
import { apiRequest, setAccessToken, tryRefreshSession } from '@anexticket/api-client';
import { preserveRootGuardOnNavigate } from '@/lib/use-root-back-guard';

const PORTAL_HINT_KEY = 'at_portal_session_hint';
export type PortalRoleHint = 'CUSTOMER' | 'ENGINEER';

interface AuthContextValue {
  user: AuthUserProfile | null;
  loading: boolean;
  roleHint: PortalRoleHint | null;
  setSession: (accessToken: string, user: AuthUserProfile) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isFieldOrCustomerUser(profile: AuthUserProfile): boolean {
  return profile.userType === 'CUSTOMER' || profile.userType === 'ENGINEER';
}

function readHint(): PortalRoleHint | null {
  if (typeof window === 'undefined') return null;
  const val = window.localStorage.getItem(PORTAL_HINT_KEY);
  return val === 'CUSTOMER' || val === 'ENGINEER' ? val : null;
}

function writeHint(val: PortalRoleHint | null): void {
  if (typeof window === 'undefined') return;
  if (val) {
    window.localStorage.setItem(PORTAL_HINT_KEY, val);
  } else {
    window.localStorage.removeItem(PORTAL_HINT_KEY);
  }
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [roleHint, setRoleHint] = useState<PortalRoleHint | null>(null);
  const [loading, setLoading] = useState(true);

  const hydrateSession = useCallback(async (isActive: () => boolean) => {
    const ok = await tryRefreshSession();
    if (ok && isActive()) {
      try {
        const res = await apiRequest<AuthUserProfile>('/auth/me', {}, false);
        if (isFieldOrCustomerUser(res.data)) {
          const hint = res.data.userType === 'ENGINEER' ? 'ENGINEER' : 'CUSTOMER';
          writeHint(hint);
          setRoleHint(hint);
          setUser(res.data);
        } else {
          setAccessToken(null);
          writeHint(null);
          setRoleHint(null);
          setUser(null);
        }
      } catch {
        setAccessToken(null);
        writeHint(null);
        setRoleHint(null);
        setUser(null);
      }
    } else if (isActive()) {
      writeHint(null);
      setRoleHint(null);
      setUser(null);
    }
    if (isActive()) setLoading(false);
  }, []);

  useIsomorphicLayoutEffect(() => {
    setRoleHint(readHint());
  }, []);

  useEffect(() => {
    let active = true;
    void hydrateSession(() => active);

    // Prevent browser Back/Forward Cache from displaying stale login/dashboard snapshots
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setLoading(true);
        void hydrateSession(() => active);
      }
    };
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      active = false;
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [hydrateSession]);

  const setSession = useCallback(
    (accessToken: string, profile: AuthUserProfile) => {
      preserveRootGuardOnNavigate();
      const hint: PortalRoleHint = profile.userType === 'ENGINEER' ? 'ENGINEER' : 'CUSTOMER';
      setAccessToken(accessToken);
      writeHint(hint);
      setRoleHint(hint);
      setUser(profile);
      setLoading(false);
      queryClient.clear();
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' }, false);
    } catch {
      // Ignore network errors
    } finally {
      setAccessToken(null);
      writeHint(null);
      setRoleHint(null);
      setUser(null);
      queryClient.clear();
    }
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user, loading, roleHint, setSession, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
