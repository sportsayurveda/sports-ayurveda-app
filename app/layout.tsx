import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { AuthProvider } from '@/components/AuthProvider';
import Nav from '@/components/Nav';
import QueueBanner from '@/components/QueueBanner';
import PwaRegister from '@/components/PwaRegister';

export const metadata: Metadata = {
  title: 'Kerala Sports Ayurveda – Daily Data',
  description: 'Daily data collection for Sports Ayurveda units in Kerala',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon-192.png', apple: '/icon-192.png' },
  appleWebApp: { capable: true, title: 'SA Data', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#1f6f4a',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <Nav />
          <QueueBanner />
          <main className="wrap">{children}</main>
          <PwaRegister />
        </AuthProvider>
      </body>
    </html>
  );
}
