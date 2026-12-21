import type { ApiErrorResponse, ApiSuccessResponse } from '@anexticket/shared';

const DEFAULT_API_BASE = 'http://localhost:4000/api/v1';

let inMemoryAccessToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;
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
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

/**
 * Single-flight refresh lock: if multiple queries hit 401 simultaneously on an
 * expired access token, only ONE POST /auth/refresh request hits the server.
 */
export function tryRefreshSession(baseUrl = configuredBaseUrl): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        setAccessToken(null);
        return false;
      }
      const json = (await res.json()) as ApiSuccessResponse<{ accessToken?: string }>;
      if (json.success && json.data.accessToken) {
        setAccessToken(json.data.accessToken);
        return true;
      }
      setAccessToken(null);
      return false;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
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
  if (inMemoryAccessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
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
    const refreshed = await tryRefreshSession(baseUrl);
    if (refreshed) {
      return apiRequest<T>(path, options, false);
    }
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
