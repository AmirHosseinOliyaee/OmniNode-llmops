import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Barlow_Condensed } from 'next/font/google';

import { ThemeProvider } from '@/components/layout/theme-provider';
import './globals.css';

const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600'],
  variable: '--font-barlow-condensed',
  display: 'swap',
});

/** Applies the persisted theme before paint so there is no light/dark flash. */
const THEME_BOOTSTRAP_SCRIPT = `(function(){try{if(window.localStorage.getItem('omninode-theme')==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();`;

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://omninode-llmops.vercel.app';

export const SITE_NAME = 'OmniNode LLMOps';

const SITE_DESCRIPTION =
  'Local-first LLMOps command center: live token burn, cost velocity, rate-limit saturation and deterministic chaos failover across DeepSeek, OpenAI, Anthropic, Google and Groq.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'OmniNode LLMOps — AI Fleet & Token Command Center',
    template: '%s | OmniNode LLMOps',
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    shortcut: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/icon.svg', type: 'image/svg+xml' }],
  },
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: 'en_US',
    url: '/',
    title: 'OmniNode LLMOps — AI Fleet & Token Command Center',
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: 'summary',
    title: 'OmniNode LLMOps — AI Fleet & Token Command Center',
    description: SITE_DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F6F6F4' },
    { media: '(prefers-color-scheme: dark)', color: '#111214' },
  ],
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html
      lang="en"
      dir="ltr"
      className={`${barlowCondensed.variable} h-full`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="min-h-full bg-canvas font-sans text-ink antialiased selection:bg-accent/15 selection:text-ink">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
