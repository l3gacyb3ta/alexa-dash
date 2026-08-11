import { NextRequest } from 'next/server';
import { bucketedSeries, coverage, hourProfile } from '@/app/lib/db';

// Windows the viewer can ask for, each with a bucket size that keeps the series
// somewhere around 100-300 points — enough to see shape, small enough to send.
const WINDOWS: Record<string, { hours: number; bucketSecs: number; label: string }> = {
  '6h':  { hours: 6,    bucketSecs: 120,  label: 'last 6 hours' },
  '24h': { hours: 24,   bucketSecs: 600,  label: 'last 24 hours' },
  '7d':  { hours: 168,  bucketSecs: 3600, label: 'last 7 days' },
  '30d': { hours: 720,  bucketSecs: 14400, label: 'last 30 days' },
};

function clampTz(raw: string | null): string {
  if (!raw) return 'UTC';
  // Postgres rejects an unknown zone, but keep obvious junk out of the query.
  return /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(raw) ? raw : 'UTC';
}

export async function GET(request: NextRequest) {
  const key = request.nextUrl.searchParams.get('window') ?? '24h';
  const win = WINDOWS[key];
  if (!win) {
    return Response.json(
      { error: 'unknown window', allowed: Object.keys(WINDOWS) },
      { status: 400 }
    );
  }
  const tz = clampTz(request.nextUrl.searchParams.get('tz'));

  try {
    const [series, profile, cover] = await Promise.all([
      bucketedSeries(win.hours, win.bucketSecs),
      hourProfile(win.hours, tz),
      coverage(win.hours),
    ]);
    return Response.json({
      window: key,
      label: win.label,
      bucketSecs: win.bucketSecs,
      tz,
      generatedAt: new Date().toISOString(),
      coverage: cover,
      series,
      profile,
    });
  } catch (e) {
    console.error('loudness summary failed', e);
    const message = e instanceof Error ? e.message : 'unknown';
    // Surface the reason: an unknown time zone and a missing table are very
    // different problems and both land here.
    return Response.json({ error: 'summary failed', detail: message }, { status: 500 });
  }
}
