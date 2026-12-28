import type { NextConfig } from 'next';

const isWindowsLocal = process.platform === 'win32' && process.env.NEXT_FORCE_STANDALONE !== 'true';

const nextConfig: NextConfig = {
  // Always emit standalone bundle in Linux/Docker/CI; skip symlinks on local Windows dev
  output: isWindowsLocal ? undefined : 'standalone',
  // Optional separate build folder, so a production build can run beside a live `next dev`
  distDir: process.env.NEXT_DIST_DIR || '.next',
  poweredByHeader: false,
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // CSP (per-request nonce) is set in src/middleware.ts
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          { key: 'Origin-Agent-Cluster', value: '?1' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
          // Browsers ignore HSTS over plain http, so local http runs are unaffected
          ...(process.env.NODE_ENV === 'production'
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]
            : []),
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self)' },
        ],
      },
    ];
  },
};

export default nextConfig;
