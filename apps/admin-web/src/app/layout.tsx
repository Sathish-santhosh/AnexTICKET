import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { AuthProvider, OpsRoleHint } from '@/lib/auth-context';
import { QueryProvider } from '@/lib/query-provider';
import { PersistentOpsShell } from '@/components/admin-shell';
import { SmoothScrollProvider } from '@/components/smooth-scroll-provider';
import { ThemeProvider } from '@/components/theme-provider';
import { ChartTooltipLayer } from '@/components/chart-tooltip';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
});
// No metric-scaled fallback face: if the webfont cannot be fetched, mono text (IDs, phones,
// audit actions) uses a normal-size system monospace instead of Arial scaled to ~135%.
const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['ui-monospace', 'SFMono-Regular', 'Consolas', 'Menlo', 'monospace'],
});

export const metadata: Metadata = {
  title: 'AnexTicket — Operations Command Center',
  description:
    'Unified AnexSECURE Admin command console and Authorized Service Partner operations desk for AnexGATE products (CCTV, Intrusion Alarm, Access Control & Time Attendance, Fire Alarm).',
  icons: {
    icon: [
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-48.png', sizes: '48x48', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

// Runs before first paint to prevent theme flash on hard refresh (follows browser by default)
const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem('at_theme_mode')||'system';var r=p==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):p;var d=document.documentElement;if(p==='system'){d.removeAttribute('data-theme');}else{d.setAttribute('data-theme',p);}d.setAttribute('data-resolved-theme',r);if(r==='dark'){d.classList.add('dark');}else{d.classList.remove('dark');}}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  // Per-request CSP nonce from src/middleware.ts (Next stamps its own scripts; ours needs it explicitly)
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const rawHint = cookieStore.get('at_ops_hint')?.value;
  const initialRoleHint: OpsRoleHint | null =
    rawHint === 'ADMIN' || rawHint === 'PARTNER_USER' ? rawHint : null;

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${jakarta.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="font-sans">
        <ThemeProvider>
          <SmoothScrollProvider>
            <QueryProvider>
              <AuthProvider initialRoleHint={initialRoleHint}>
                <PersistentOpsShell>{children}</PersistentOpsShell>
              </AuthProvider>
            </QueryProvider>
          </SmoothScrollProvider>
          <ChartTooltipLayer />
        </ThemeProvider>
      </body>
    </html>
  );
}
