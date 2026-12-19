'use client';

import { useEffect } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export interface GlobalErrorProps {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}

/**
 * Root-level fallback error boundary. Replaces the root layout when the layout
 * itself fails, so it supplies its own <html> and <body> shell and minimal
 * inline styles that do not depend on the design-system stylesheet.
 */
export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      console.error('[omninode] root layout crashed', error);
    }
  }, [error]);

  return (
    <html lang="en" dir="ltr">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#f6f6f4',
          color: '#141517',
          fontFamily:
            '"Barlow Condensed", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
          padding: '24px',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '420px',
            borderRadius: '10px',
            border: '1px solid #e3e4df',
            backgroundColor: '#ffffff',
            padding: '24px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                display: 'grid',
                placeItems: 'center',
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                border: '1px solid #f3c6cf',
                backgroundColor: '#fdf0f2',
                color: '#9f1239',
              }}
            >
              <AlertTriangle size={14} aria-hidden="true" />
            </span>
            <span
              style={{
                fontSize: '16px',
                fontWeight: 500,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: '#818591',
              }}
            >
              Application error
            </span>
          </div>

          <h1
            style={{
              margin: '16px 0 0',
              fontSize: '28px',
              fontWeight: 600,
              lineHeight: 1.25,
              letterSpacing: '-0.02em',
            }}
          >
            OmniNode could not start.
          </h1>
          <p style={{ margin: '8px 0 0', fontSize: '18px', lineHeight: 1.6, color: '#52555e' }}>
            The root layout failed to render. Your local IndexedDB data is untouched. Reload the
            application to try again.
          </p>

          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: '20px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '36px',
              padding: '0 14px',
              borderRadius: '6px',
              border: '1px solid #1f4ce6',
              backgroundColor: '#1f4ce6',
              color: '#ffffff',
              fontSize: '17px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Try Again
          </button>
        </div>
      </body>
    </html>
  );
}
