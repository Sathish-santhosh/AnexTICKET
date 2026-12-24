'use client';

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthUserProfile, PermissionCode } from '@anexticket/shared';
import { ApiClientError, apiRequest, onSessionExpired, refreshSession, setAccessToken } from '@anexticket/api-client';
import { preserveRootGuardOnNavigate } from '@/lib/use-root-back-guard';

const OPS_HINT_KEY = 'at_ops_session_hint';
export const OPS_HINT_COOKIE = 'at_ops_hint';
export type OpsRoleHint = 'ADMIN' | 'PARTNER_USER';

interface AuthContextValue {
  user: AuthUserProfile | null;
  loading: boolean;
  hintChecked: boolean;
  roleHint: OpsRoleHint | null;
  sessionOffline: boolean;
  retrySession: () => Promise<void>;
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
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  if (val) {
    window.localStorage.setItem(OPS_HINT_KEY, val);
    document.cookie = `${OPS_HINT_COOKIE}=${val}; Path=/; Max-Age=604800; SameSite=Lax${secure}`;
  } else {
    window.localStorage.removeItem(OPS_HINT_KEY);
    document.cookie = `${OPS_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  }
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function AuthProvider({
  children,
  initialRoleHint = null,
}: {
  children: React.ReactNode;
  initialRoleHint?: OpsRoleHint | null;
}) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [roleHint, setRoleHint] = useState<OpsRoleHint | null>(initialRoleHint);
  const [hintChecked, setHintChecked] = useState(true);
  const [loading, setLoading] = useState(true);
  const [sessionOffline, setSessionOffline] = useState(false);
  const hydrationStartedRef = useRef(false);
  const mountedRef = useRef(true);
  const retryWhenOnlineRef = useRef(false);

  const hydrateSession = useCallback(async () => {
    const outcome = await refreshSession();
    if (!mountedRef.current) return;
    retryWhenOnlineRef.current = outcome === 'offline';
    if (outcome === 'offline') {
      // Network/API outage is NOT a logout: preserve existing user & roleHint so we NEVER show login.
      setSessionOffline(true);
      setLoading(false);
      return;
    }
    if (outcome === 'ok') {
      try {
        const res = await apiRequest<AuthUserProfile>('/auth/me', {}, false);
        if (!mountedRef.current) return;
        setSessionOffline(false);
        retryWhenOnlineRef.current = false;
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
      } catch (err) {
        if (!mountedRef.current) return;
        const isAuthRejection =
          err instanceof ApiClientError && (err.status === 401 || err.status === 403);
        if (isAuthRejection) {
          setSessionOffline(false);
          retryWhenOnlineRef.current = false;
          setAccessToken(null);
          writeHint(null);
          setRoleHint(null);
          setUser(null);
        } else {
          // API stopped / 5xx / timeout while loading profile: keep session alive and wait to retry.
          setSessionOffline(true);
          retryWhenOnlineRef.current = true;
        }
      }
    } else {
      // Explicit 401/403 refresh rejection (expired or revoked token)
      setSessionOffline(false);
      retryWhenOnlineRef.current = false;
      writeHint(null);
      setRoleHint(null);
      setUser(null);
    }
    if (mountedRef.current) setLoading(false);
  }, []);

  const retrySession = useCallback(async () => {
    setLoading(true);
    await hydrateSession();
  }, [hydrateSession]);

  useIsomorphicLayoutEffect(() => {
    // Sync legacy localStorage hint into cookie for existing signed-in sessions
    const stored = readHint();
    if (stored && !initialRoleHint) {
      writeHint(stored);
      setRoleHint(stored);
    } else if (initialRoleHint && !stored) {
      window.localStorage.setItem(OPS_HINT_KEY, initialRoleHint);
    }
    setHintChecked(true);
  }, [initialRoleHint]);

  useEffect(() => {
    mountedRef.current = true;
    // Prevent React 19 StrictMode double-mount from firing a second refresh rotation
    if (!hydrationStartedRef.current) {
      hydrationStartedRef.current = true;
      void hydrateSession();
    }

    // Prevent browser Back/Forward Cache from displaying stale login/dashboard snapshots
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setLoading(true);
        void hydrateSession();
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    const handleOnline = () => {
      if (retryWhenOnlineRef.current) void hydrateSession();
    };
    window.addEventListener('online', handleOnline);
    // Periodically retry while API is down so returning online restores the protected page automatically
    const retryTimer = window.setInterval(() => {
      if (retryWhenOnlineRef.current) void hydrateSession();
    }, 15_000);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('online', handleOnline);
      window.clearInterval(retryTimer);
    };
  }, [hydrateSession]);

  // Refresh cookie rejected mid-session: drop the user so the shell sends them to sign-in
  // instead of leaving every page stuck on "Request failed".
  useEffect(
    () =>
      onSessionExpired(() => {
        setSessionOffline(false);
        retryWhenOnlineRef.current = false;
        writeHint(null);
        setRoleHint(null);
        setUser(null);
        queryClient.clear();
      }),
    [queryClient],
  );

  const setSession = useCallback(
    (accessToken: string, profile: AuthUserProfile) => {
      preserveRootGuardOnNavigate();
      const hint: OpsRoleHint = profile.userType === 'PARTNER_USER' ? 'PARTNER_USER' : 'ADMIN';
      setSessionOffline(false);
      retryWhenOnlineRef.current = false;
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
      setSessionOffline(false);
      retryWhenOnlineRef.current = false;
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
    <AuthContext.Provider value={{ user, loading, hintChecked, roleHint, sessionOffline, retrySession, setSession, logout, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
