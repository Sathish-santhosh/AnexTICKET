/**
 * Shared TanStack Query key factory (single source of truth for cache invalidation).
 */
export const queryKeys = {
  health: {
    ready: ['health', 'ready'] as const,
  },
  auth: {
    me: ['auth', 'me'] as const,
  },
  admin: {
    overview: ['admin', 'overview'] as const,
    users: (page = 1, limit = 50) => ['admin', 'users', { page, limit }] as const,
    auditLogs: (page = 1, limit = 50, action = '') =>
      ['admin', 'audit-logs', { page, limit, action }] as const,
    auditVerify: ['admin', 'audit-logs', 'verify'] as const,
  },
  settings: {
    masterData: ['settings', 'master-data'] as const,
    appConfig: ['settings', 'app-config'] as const,
  },
  geo: {
    pincodes: (q: string) => ['geo', 'pincodes', q.trim()] as const,
  },
} as const;
