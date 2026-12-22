'use client';

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthUserProfile } from '@anexticket/shared';
import { apiRequest, setAccessToken, tryRefreshSession } from '@anexticket/api-client';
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
  const hydrationStartedRef = useRef(false);
  const mountedRef = useRef(true);

  const hydrateSession = useCallback(async () => {
    const ok = await tryRefreshSession();
    if (!mountedRef.current) return;
    if (ok) {
      try {
        const res = await apiRequest<AuthUserProfile>('/auth/me', {}, false);
        if (!mountedRef.current) return;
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
        if (!mountedRef.current) return;
        setAccessToken(null);
        writeHint(null);
        setRoleHint(null);
        setUser(null);
      }
    } else {
      writeHint(null);
      setRoleHint(null);
      setUser(null);
    }
    if (mountedRef.current) setLoading(false);
  }, []);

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

    return () => {
      mountedRef.current = false;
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
      // Phase 4f: job details cached for offline use leave a shared phone too
      void clearCachedJobs();
    }
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user, loading, hintChecked, roleHint, setSession, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
