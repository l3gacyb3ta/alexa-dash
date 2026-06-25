'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function Clock({ invert = false }: { invert?: boolean }) {
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const tick = setInterval(() => setNow(new Date()), 1000);
    const refresh = setInterval(() => router.refresh(), 2 * 60 * 1000);
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
    };
  }, [router]);

  if (!now) return null;

  const date = now.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: '2-digit',
  });
  const time = now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: false,
  });

  return (
    <div className="flex items-baseline gap-3 font-mono">
      <span style={{ color: invert ? 'var(--p-bg)' : 'var(--p-c2)', opacity: invert ? 0.7 : 1 }} className="text-sm tabular-nums">{date}</span>
      <span style={{ color: invert ? 'var(--p-bg)' : 'var(--p-c1)' }} className="text-xl font-semibold tabular-nums">{time}</span>
    </div>
  );
}
