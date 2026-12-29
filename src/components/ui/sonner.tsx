'use client';

import * as React from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

function Toaster({ theme = 'dark', ...props }: ToasterProps) {
  return (
    <Sonner
      theme={theme}
      position="top-center"
      offset="max(0.75rem, env(safe-area-inset-top))"
      mobileOffset="max(0.75rem, env(safe-area-inset-top))"
      richColors
      closeButton
      duration={3200}
      style={
        {
          '--normal-bg': 'var(--card)',
          '--normal-border': 'var(--border)',
          '--normal-text': 'var(--card-foreground)',
        } as React.CSSProperties
      }
      toastOptions={{
        style: {
          backgroundColor: 'var(--card)',
          color: 'var(--card-foreground)',
          borderColor: 'var(--border)',
        },
        classNames: {
          toast:
            'rounded-2xl border border-border bg-card text-card-foreground shadow-xl font-semibold text-sm',
          title: 'font-bold text-foreground',
          description: 'text-xs text-muted-foreground',
          actionButton:
            'min-h-11 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground',
          cancelButton:
            'min-h-11 rounded-lg bg-secondary px-3 text-xs font-bold text-secondary-foreground',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
