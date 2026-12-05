import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { SiteFooter } from '../components/layout/site-footer';
import { SiteNav } from '../components/layout/site-nav';
import { fontVariables } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'ScamShield', template: '%s · ScamShield' },
  description:
    'Paste a message, link or screenshot. ScamShield shows you the red flags, explains them, and tells you what to do next.',
};

export const viewport: Viewport = {
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-control focus:bg-surface-2 focus:px-4 focus:py-2 focus:text-text"
        >
          Skip to content
        </a>
        <SiteNav />
        <div id="main">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
