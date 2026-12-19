'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthUserProfile, PermissionCode } from '@anexticket/shared';
import { apiRequest, setAccessToken, tryRefreshSession } from '@anexticket/api-client';

interface AuthContextValue {
  user: AuthUserProfile | null;
  loading: boolean;
  setSession: (accessToken: string, user: AuthUserProfile) => void;
  logout: () => Promise<void>;
  hasPermission: (perm: PermissionCode) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const ok = await tryRefreshSession();
      if (ok && active) {
        try {
          const res = await apiRequest<AuthUserProfile>('/auth/me', {}, false);
          if (res.data.userType === 'ADMIN') {
            setUser(res.data);
          } else {
            setAccessToken(null);
          }
        } catch {
          setAccessToken(null);
        }
      }
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const setSession = useCallback(
    (accessToken: string, profile: AuthUserProfile) => {
      setAccessToken(accessToken);
      setUser(profile);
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
      setUser(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const hasPermission = useCallback(
    (perm: PermissionCode) => Boolean(user?.permissions.includes(perm)),
    [user],
  );

  return (
    <AuthContext.Provider value={{ user, loading, setSession, logout, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
