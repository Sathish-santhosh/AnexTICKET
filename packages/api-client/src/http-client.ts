import type { ApiErrorDetail, ApiErrorResponse, ApiSuccessResponse } from '@anexticket/shared';

const DEFAULT_API_BASE = 'http://localhost:4000/api/v1';

let inMemoryAccessToken: string | null = null;
/** ok = new access token; expired = server rejected the refresh cookie; offline = network/server error. */
export type RefreshOutcome = 'ok' | 'expired' | 'offline';

let refreshInFlight: Promise<RefreshOutcome> | null = null;
const sessionExpiredListeners = new Set<() => void>();

/**
 * Subscribe to "the session is gone" (refresh cookie rejected after a 401).
 * Auth providers use it to clear the signed-in user so the shell redirects to login.
 */
export function onSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

function emitSessionExpired(): void {
  for (const listener of sessionExpiredListeners) {
    try {
      listener();
    } catch {
      /* a listener must never break the request path */
    }
  }
}
let configuredBaseUrl = DEFAULT_API_BASE;

export function configureApiClient(options: { baseUrl?: string }): void {
  if (options.baseUrl) {
    configuredBaseUrl = options.baseUrl.replace(/\/+$/, '');
  }
}

export function getApiBaseUrl(): string {
  return configuredBaseUrl;
}

export function getHealthBaseUrl(): string {
  return configuredBaseUrl.replace(/\/api\/v\d+\/?$/, '');
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly requestId?: string,
    public readonly details: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

/**
 * Single-flight refresh lock: if multiple queries hit 401 simultaneously on an
 * expired access token, only ONE POST /auth/refresh request hits the server.
 */
export function refreshSession(baseUrl = configuredBaseUrl): Promise<RefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async (): Promise<RefreshOutcome> => {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Network failure: keep the current token, the session may still be valid.
      return 'offline';
    }
    try {
      if (res.status >= 500) return 'offline';
      if (!res.ok) {
        setAccessToken(null);
        return 'expired';
      }
      const json = (await res.json()) as ApiSuccessResponse<{ accessToken?: string }>;
      if (json.success && json.data.accessToken) {
        setAccessToken(json.data.accessToken);
        return 'ok';
      }
      setAccessToken(null);
      return 'expired';
    } catch {
      return 'offline';
    }
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

/** Boolean form of {@link refreshSession}, kept for existing callers. */
export async function tryRefreshSession(baseUrl = configuredBaseUrl): Promise<boolean> {
  return (await refreshSession(baseUrl)) === 'ok';
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true,
): Promise<ApiSuccessResponse<T>> {
  const baseUrl = configuredBaseUrl;
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const sentToken = inMemoryAccessToken;
  if (sentToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${sentToken}`);
  }

  const targetUrl = path.startsWith('/health/')
    ? `${getHealthBaseUrl()}${path}`
    : `${baseUrl}${path}`;

  const res = await fetch(targetUrl, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (
    res.status === 401 &&
    retryOn401 &&
    !path.startsWith('/auth/') &&
    !path.startsWith('/partner-onboarding/')
  ) {
    // Another request already rotated the token while this one was in flight:
    // retry with the new token instead of rotating it a second time.
    if (inMemoryAccessToken && inMemoryAccessToken !== sentToken) {
      return apiRequest<T>(path, options, false);
    }
    const outcome = await refreshSession(baseUrl);
    if (outcome === 'ok') {
      return apiRequest<T>(path, options, false);
    }
    if (outcome === 'expired') emitSessionExpired();
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      throw new ApiClientError('HTTP_ERROR', `Request failed (${res.status})`, res.status);
    }
    return { success: true, data: undefined as T };
  }

  const json = (await res.json()) as ApiSuccessResponse<T> | ApiErrorResponse;
  if (!res.ok || !json.success) {
    const errPayload = json as ApiErrorResponse;
    throw new ApiClientError(
      errPayload?.error?.code || 'REQUEST_FAILED',
      errPayload?.error?.message || 'Request failed',
      res.status,
      errPayload?.requestId,
      Array.isArray(errPayload?.error?.details) ? errPayload.error.details : [],
    );
  }
  return json as ApiSuccessResponse<T>;
}

export interface OrvalRequestConfig {
  url: string;
  method: string;
  params?: Record<string, unknown>;
  data?: unknown;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

/**
 * Orval v7 custom mutator adapter so generated TanStack Query hooks share the exact
 * same ES256 in-memory token & single-flight httpOnly cookie refresh pipeline.
 */
export async function orvalMutator<T>(
  config: OrvalRequestConfig,
  options?: RequestInit,
): Promise<T> {
  const basePath = config.url.replace(/^\/api\/v1/, '');
  let queryString = '';
  if (config.params) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(config.params)) {
      if (value !== undefined && value !== null && value !== '') {
        search.set(key, String(value));
      }
    }
    const encoded = search.toString();
    if (encoded) {
      queryString = basePath.includes('?') ? `&${encoded}` : `?${encoded}`;
    }
  }

  const response = await apiRequest<T>(`${basePath}${queryString}`, {
    ...options,
    method: config.method,
    headers: {
      ...(options?.headers as Record<string, string> | undefined),
      ...(config.headers as Record<string, string> | undefined),
    },
    signal: config.signal ?? options?.signal,
    ...(config.data !== undefined ? { body: JSON.stringify(config.data) } : {}),
  });
  return response.data;
}

export async function checkApiReady(): Promise<boolean> {
  try {
    const res = await fetch(`${getHealthBaseUrl()}/health/ready`, { cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  }
}
