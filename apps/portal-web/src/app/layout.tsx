import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { AuthProvider, PortalRoleHint } from '@/lib/auth-context';
import { QueryProvider } from '@/lib/query-provider';
import { SmoothScrollProvider } from '@/components/smooth-scroll-provider';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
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
  title: 'AnexTicket by AnexGATE — Customer & Field Engineer Support Portal',
  description:
    'Official AnexSECURE pan-India support portal for CCTV surveillance, intrusion alarm, access control & time attendance, and fire alarm systems.',
  icons: {
    icon: [
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-48.png', sizes: '48x48', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const rawHint = cookieStore.get('at_portal_hint')?.value;
  const initialRoleHint: PortalRoleHint | null =
    rawHint === 'CUSTOMER' || rawHint === 'ENGINEER' ? rawHint : null;

  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="font-sans">
        <SmoothScrollProvider>
          <QueryProvider>
            <AuthProvider initialRoleHint={initialRoleHint}>{children}</AuthProvider>
          </QueryProvider>
        </SmoothScrollProvider>
      </body>
    </html>
  );
}
