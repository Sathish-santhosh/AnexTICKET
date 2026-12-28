import { NextRequest, NextResponse } from 'next/server';

/**
 * Per-request nonce Content-Security-Policy (Next.js guide: app/guides/content-security-policy).
 * Next reads the nonce from the request CSP header and stamps it on its own scripts; the root
 * layout passes it to the theme-init script. Chunks load from 'self'.
 *
 * style-src keeps 'unsafe-inline' on purpose: React style props and Leaflet's marker / tooltip HTML
 * use inline style attributes, which a nonce cannot cover (and a nonce would disable 'unsafe-inline').
 */

const isDev = process.env.NODE_ENV === 'development';

function origin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url.replace(/\{s\}\./, '')).origin;
  } catch {
    return null;
  }
}

const apiOrigin = origin(process.env.NEXT_PUBLIC_API_URL) ?? 'http://localhost:4000';
const tileOrigin = origin(process.env.NEXT_PUBLIC_MAP_TILE_URL);
const localStack = /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(apiOrigin);
// Presigned S3 uploads / document previews; extra hosts (CDN, MinIO) via NEXT_PUBLIC_UPLOAD_ORIGIN (comma list)
const storage = [
  'https://*.amazonaws.com',
  ...(process.env.NEXT_PUBLIC_UPLOAD_ORIGIN ?? '').split(',').map((s) => s.trim()).filter(Boolean),
];
const local = isDev || localStack ? ['http://localhost:*', 'http://127.0.0.1:*'] : [];
const tiles = ['https://tile.openstreetmap.org', 'https://*.tile.openstreetmap.org', ...(tileOrigin ? [tileOrigin] : [])];

function buildCsp(nonce: string): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    // No 'strict-dynamic': it ignores 'self', and Next's next/dynamic preload <link>s carry no nonce, so
    // they were blocked. Same-origin chunks + nonce'd inline scripts only; injected inline code still fails.
    'script-src': ["'self'", `'nonce-${nonce}'`, ...(isDev ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', ...tiles, ...storage, ...local],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", apiOrigin, ...storage, ...local, ...(isDev ? ['ws:', 'wss:'] : [])],
    'media-src': ["'self'", 'blob:'],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'frame-src': ["'none'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${[...new Set(v)].join(' ')}`);
  // Only when the app really runs on HTTPS (would break a plain-http local production test)
  if (!isDev && apiOrigin.startsWith('https://')) parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}

export function middleware(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: skip build assets, images and router prefetches (they carry no HTML)
      source: '/((?!_next/static|_next/image|brand/|favicon|apple-touch-icon|.*\\.(?:png|jpg|jpeg|svg|ico|webp|txt|xml|json)$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
