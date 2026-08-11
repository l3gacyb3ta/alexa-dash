'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

declare global {
  interface Window {
    fully?: {
      bind: (event: string, handler: (action: string, keyCode: number) => void) => void;
      unbind: (event: string, handler: (action: string, keyCode: number) => void) => void;
    };
  }
}

const VOLUME_UP = 24;

export default function AwayOverlay() {
  // Kiosk controls. Other routes (the loudness report) are read on a laptop
  // where these key handlers would blank the page for no reason.
  const pathname = usePathname();
  const [away, setAway] = useState(false);

  useEffect(() => {
    if (pathname !== '/') return;
    const toggle = () => setAway(prev => !prev);

    if (window.fully) {
      const handler = (action: string, keyCode: number) => {
        if (action === 'down' && keyCode === VOLUME_UP) toggle();
      };
      window.fully.bind('keyEvent', handler);
      return () => window.fully?.unbind('keyEvent', handler);
    }

    // Fallback for non-Fully browsers (dev / testing)
    const keyHandler = (e: KeyboardEvent) => {
      // alert(e.key)
      if (e.key === 'AudioVolumeUp' || e.key === "h") {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener('keydown', keyHandler);
    return () => document.removeEventListener('keydown', keyHandler);
  }, [pathname]);

  if (!away) return null;

  return (
    <div
      style={{ backgroundColor: 'var(--p-bg)', transition: 'background-color 0.8s ease' }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3"
    >
      <div style={{ color: 'var(--p-c1)' }} className="text-9xl font-bold tracking-tight uppercase">
        Away from desk
      </div>
      <div style={{ color: 'var(--p-c2)' }} className="text-sm uppercase tracking-widest">
        Volume up to return
      </div>
    </div>
  );
}
