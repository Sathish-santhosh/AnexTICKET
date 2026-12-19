'use client';

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthUserProfile, PermissionCode } from '@anexticket/shared';
import { apiRequest, setAccessToken, tryRefreshSession } from '@anexticket/api-client';
import { preserveRootGuardOnNavigate } from '@/lib/use-root-back-guard';

const OPS_HINT_KEY = 'at_ops_session_hint';
export type OpsRoleHint = 'ADMIN' | 'PARTNER_USER';

interface AuthContextValue {
  user: AuthUserProfile | null;
  loading: boolean;
  roleHint: OpsRoleHint | null;
  setSession: (accessToken: string, user: AuthUserProfile) => void;
  logout: () => Promise<void>;
  hasPermission: (perm: PermissionCode) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isOperationsUser(profile: AuthUserProfile): boolean {
  return profile.userType === 'ADMIN' || profile.userType === 'PARTNER_USER';
}

function readHint(): OpsRoleHint | null {
  if (typeof window === 'undefined') return null;
  const val = window.localStorage.getItem(OPS_HINT_KEY);
  return val === 'ADMIN' || val === 'PARTNER_USER' ? val : null;
}

function writeHint(val: OpsRoleHint | null): void {
  if (typeof window === 'undefined') return;
  if (val) {
    window.localStorage.setItem(OPS_HINT_KEY, val);
  } else {
    window.localStorage.removeItem(OPS_HINT_KEY);
  }
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [roleHint, setRoleHint] = useState<OpsRoleHint | null>(null);
  const [loading, setLoading] = useState(true);

  const hydrateSession = useCallback(async (isActive: () => boolean) => {
    const ok = await tryRefreshSession();
    if (ok && isActive()) {
      try {
        const res = await apiRequest<AuthUserProfile>('/auth/me', {}, false);
        if (isOperationsUser(res.data)) {
          const hint = res.data.userType === 'PARTNER_USER' ? 'PARTNER_USER' : 'ADMIN';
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
      const hint: OpsRoleHint = profile.userType === 'PARTNER_USER' ? 'PARTNER_USER' : 'ADMIN';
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
      // Ignore network errors during logout
    } finally {
      setAccessToken(null);
      writeHint(null);
      setRoleHint(null);
      setUser(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const hasPermission = useCallback(
    (perm: PermissionCode) => Boolean(user?.permissions.includes(perm)),
    [user],
  );

  return (
    <AuthContext.Provider value={{ user, loading, roleHint, setSession, logout, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
