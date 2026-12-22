import type { NextConfig } from 'next';

const isWindowsLocal = process.platform === 'win32' && process.env.NEXT_FORCE_STANDALONE !== 'true';

const nextConfig: NextConfig = {
  // Always emit standalone bundle in Linux/Docker/CI; skip symlinks on local Windows dev
  output: isWindowsLocal ? undefined : 'standalone',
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
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self)' },
        ],
      },
    ];
  },
};

export default nextConfig;
