import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/lib/auth-context';
import { QueryProvider } from '@/lib/query-provider';
import { SmoothScrollProvider } from '@/components/smooth-scroll-provider';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: 'AnexTicket by AnexGATE — Unified Support for CCTV, Routers, Firewalls & OT Shield',
  description:
    'Official AnexSECURE pan-India support portal for CCTV surveillance, enterprise routers, firewalls, and OT Shield industrial security.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="font-sans">
        <SmoothScrollProvider>
          <QueryProvider>
            <AuthProvider>{children}</AuthProvider>
          </QueryProvider>
        </SmoothScrollProvider>
      </body>
    </html>
  );
}
