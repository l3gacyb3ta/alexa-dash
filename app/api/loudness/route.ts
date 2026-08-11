import { NextRequest } from 'next/server';
import { insertSamples, recentSamples } from '@/app/lib/db';
import { DBFS_FLOOR, type LoudnessSample } from '@/app/lib/loudness';

// A batch is normally 6 windows; the cap only matters after a long outage,
// when the panel drains its backlog.
const MAX_BATCH = 500;
const MAX_DEVICE_LEN = 64;

/** Reject clock-skewed or replayed timestamps rather than poisoning the series. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_SKEW_MS = 5 * 60 * 1000;

function authorized(request: NextRequest): boolean {
  const expected = process.env.LOUDNESS_INGEST_TOKEN;
  if (!expected) return true; // unset → open, same posture as the rest of the dash
  if (request.headers.get('authorization') === `Bearer ${expected}`) return true;
  // sendBeacon() can't set headers, so the unload flush passes ?token= instead.
  return request.nextUrl.searchParams.get('token') === expected;
}

function parseSample(raw: unknown, now: number): LoudnessSample | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { ts, leqDbfs, peakDbfs, frames } = raw as Record<string, unknown>;

  if (typeof ts !== 'string') return null;
  const at = Date.parse(ts);
  if (Number.isNaN(at) || at < now - MAX_AGE_MS || at > now + MAX_SKEW_MS) return null;

  if (typeof leqDbfs !== 'number' || !Number.isFinite(leqDbfs)) return null;
  if (typeof peakDbfs !== 'number' || !Number.isFinite(peakDbfs)) return null;
  if (typeof frames !== 'number' || !Number.isFinite(frames) || frames <= 0) return null;

  return {
    ts: new Date(at).toISOString(),
    leqDbfs: Math.min(0, Math.max(DBFS_FLOOR, leqDbfs)),
    peakDbfs: Math.min(0, Math.max(DBFS_FLOOR, peakDbfs)),
    frames: Math.round(frames),
  };
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'invalid json' }, { status: 400 });
  }

  const { device, samples } = (body ?? {}) as Record<string, unknown>;
  if (typeof device !== 'string' || device.length === 0 || device.length > MAX_DEVICE_LEN) {
    return Response.json({ error: 'invalid device' }, { status: 400 });
  }
  if (!Array.isArray(samples) || samples.length === 0) {
    return Response.json({ error: 'invalid samples' }, { status: 400 });
  }
  if (samples.length > MAX_BATCH) {
    return Response.json({ error: `batch exceeds ${MAX_BATCH}` }, { status: 413 });
  }

  const now = Date.now();
  const parsed: LoudnessSample[] = [];
  for (const raw of samples) {
    const sample = parseSample(raw, now);
    if (sample) parsed.push(sample);
  }
  if (parsed.length === 0) {
    return Response.json({ error: 'no valid samples' }, { status: 400 });
  }

  try {
    const written = await insertSamples(device, parsed);
    // Split the two ways a sample can fail to land: `rejected` is malformed
    // input worth investigating, `duplicates` is a retry working as designed.
    return Response.json({
      written,
      duplicates: parsed.length - written,
      rejected: samples.length - parsed.length,
    });
  } catch (e) {
    console.error('loudness insert failed', e);
    return Response.json({ error: 'insert failed' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  const raw = Number(request.nextUrl.searchParams.get('limit') ?? 60);
  const limit = Number.isFinite(raw) ? Math.min(1000, Math.max(1, Math.trunc(raw))) : 60;

  try {
    return Response.json({ samples: await recentSamples(limit) });
  } catch (e) {
    console.error('loudness read failed', e);
    return Response.json({ error: 'read failed' }, { status: 500 });
  }
}
