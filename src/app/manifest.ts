import type { MetadataRoute } from 'next';

/**
 * Native Next.js web app manifest, served at `/manifest.webmanifest`.
 *
 * OmniNode is a local-first command center: it installs as a standalone window
 * while all telemetry, traces and routing state stay in IndexedDB, so the
 * manifest only declares identity, chrome colours and the scalable icon.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'OmniNode LLMOps — AI Fleet & Token Command Center',
    short_name: 'OmniNode',
    description:
      'Enterprise LLMOps command center for real-time token telemetry, autonomous agent trace inspection, provider fleet governance, and deterministic failover routing.',
    start_url: '/',
    display: 'standalone',
    background_color: '#F6F6F4',
    theme_color: '#141517',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
