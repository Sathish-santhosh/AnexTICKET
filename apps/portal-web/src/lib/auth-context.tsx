'use client';

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthUserProfile } from '@anexticket/shared';
import { ApiClientError, apiRequest, onSessionExpired, refreshSession, setAccessToken } from '@anexticket/api-client';
import { preserveRootGuardOnNavigate } from '@/lib/use-root-back-guard';
import { clearCachedJobs } from '@/lib/offline-outbox';

const PORTAL_HINT_KEY = 'at_portal_session_hint';
export const PORTAL_HINT_COOKIE = 'at_portal_hint';
export type PortalRoleHint = 'CUSTOMER' | 'ENGINEER';

interface AuthContextValue {
  user: AuthUserProfile | null;
  loading: boolean;
  hintChecked: boolean;
  roleHint: PortalRoleHint | null;
  sessionOffline: boolean;
  retrySession: () => Promise<void>;
  setSession: (accessToken: string, user: AuthUserProfile) => void;
  /** Patch the signed-in profile after a self-service edit (e.g. name) so headers/greetings update. */
  updateUser: (patch: Partial<AuthUserProfile>) => void;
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
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  if (val) {
    window.localStorage.setItem(PORTAL_HINT_KEY, val);
    document.cookie = `${PORTAL_HINT_COOKIE}=${val}; Path=/; Max-Age=604800; SameSite=Lax${secure}`;
  } else {
    window.localStorage.removeItem(PORTAL_HINT_KEY);
    document.cookie = `${PORTAL_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  }
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function AuthProvider({
  children,
  initialRoleHint = null,
}: {
  children: React.ReactNode;
  initialRoleHint?: PortalRoleHint | null;
}) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [roleHint, setRoleHint] = useState<PortalRoleHint | null>(initialRoleHint);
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
          setSessionOffline(true);
          retryWhenOnlineRef.current = true;
        }
      }
    } else {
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
    const stored = readHint();
    if (stored && !initialRoleHint) {
      writeHint(stored);
      setRoleHint(stored);
    } else if (initialRoleHint && !stored) {
      window.localStorage.setItem(PORTAL_HINT_KEY, initialRoleHint);
    }
    setHintChecked(true);
  }, [initialRoleHint]);

  useEffect(() => {
    mountedRef.current = true;
    if (!hydrationStartedRef.current) {
      hydrationStartedRef.current = true;
      void hydrateSession();
    }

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
      const hint: PortalRoleHint = profile.userType === 'ENGINEER' ? 'ENGINEER' : 'CUSTOMER';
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
      // Ignore network errors
    } finally {
      setSessionOffline(false);
      retryWhenOnlineRef.current = false;
      setAccessToken(null);
      writeHint(null);
      setRoleHint(null);
      setUser(null);
      queryClient.clear();
      // Phase 4f: job details cached for offline use leave a shared phone too
      void clearCachedJobs();
    }
  }, [queryClient]);

  const updateUser = useCallback((patch: Partial<AuthUserProfile>) => {
    setUser((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, hintChecked, roleHint, sessionOffline, retrySession, setSession, updateUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
