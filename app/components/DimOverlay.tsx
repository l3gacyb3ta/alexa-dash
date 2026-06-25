'use client';

import { useEffect, useState } from 'react';

const VOLUME_DOWN = 25;

export default function DimOverlay() {
  const [dimmed, setDimmed] = useState(false);

  useEffect(() => {
    const toggle = () => setDimmed(prev => !prev);

    if (window.fully) {
      const handler = (action: string, keyCode: number) => {
        if (action === 'down' && keyCode === VOLUME_DOWN) toggle();
      };
      window.fully.bind('keyEvent', handler);
      return () => window.fully?.unbind('keyEvent', handler);
    }

    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'g') {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener('keydown', keyHandler);
    return () => document.removeEventListener('keydown', keyHandler);
  }, []);

  return (
    <div
      className="fixed inset-0 z-40 pointer-events-none transition-opacity duration-700"
      style={{ backgroundColor: 'black', opacity: dimmed ? 0.6 : 0 }}
    />
  );
}
