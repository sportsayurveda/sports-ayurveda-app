import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { AuthProvider } from '@/components/AuthProvider';
import Nav from '@/components/Nav';

export const metadata: Metadata = {
  title: 'Kerala Sports Ayurveda – Daily Data',
  description: 'Daily data collection for Sports Ayurveda units in Kerala',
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
          <main className="wrap">{children}</main>
        </AuthProvider>
      </body>
    </html>
  );
}
