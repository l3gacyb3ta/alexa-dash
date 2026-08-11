import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import type { LoudnessSample } from '@/app/lib/loudness';

// Lazy so that a missing DATABASE_URL fails on the request that needs it,
// rather than at import time — the rest of the dashboard still renders.
let client: NeonQueryFunction<false, false> | null = null;

function db(): NeonQueryFunction<false, false> {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    client = neon(url);
  }
  return client;
}

/**
 * One multi-row INSERT so a batch costs a single round trip. $1 is the device,
 * shared by every row; each sample then claims the next four placeholders.
 */
export function buildInsert(
  device: string,
  samples: LoudnessSample[]
): { text: string; params: unknown[] } {
  const params: unknown[] = [device];
  const rows = samples.map((s) => {
    const n = params.length + 1;
    params.push(s.ts, s.leqDbfs, s.peakDbfs, s.frames);
    return `($${n}, $1, $${n + 1}, $${n + 2}, $${n + 3})`;
  });

  return {
    // A retried batch legitimately resends windows we already stored, so let the
    // unique index absorb them. RETURNING then counts what was actually written
    // rather than what was offered.
    text: `insert into office_loudness (ts, device, leq_dbfs, peak_dbfs, frames)
           values ${rows.join(', ')}
           on conflict (ts, device) do nothing
           returning ts`,
    params,
  };
}

export async function insertSamples(
  device: string,
  samples: LoudnessSample[]
): Promise<number> {
  if (samples.length === 0) return 0;
  const { text, params } = buildInsert(device, samples);
  const written = await db().query(text, params);
  return Array.isArray(written) ? written.length : 0;
}

export type LoudnessRow = {
  ts: string;
  device: string;
  leq_dbfs: number;
  peak_dbfs: number;
  frames: number;
};

export async function recentSamples(limit: number): Promise<LoudnessRow[]> {
  const rows = await db().query(
    `select ts, device, leq_dbfs, peak_dbfs, frames
     from office_loudness
     order by ts desc
     limit $1`,
    [limit]
  );
  return rows as LoudnessRow[];
}

// Averaging happens in SQL, in the power domain, for the same reason the client
// does it that way: mean-of-decibels under-reports loud moments badly. Every
// aggregate below converts to power, averages, and converts back exactly once.
const LEQ = `(10 * log(10::numeric, avg(power(10::numeric, (leq_dbfs / 10.0)::numeric))))::float8`;

export type Bucket = { bucket: string; leq: number; peak: number; n: number };
export type ProfileCell = { dow: number; hour: number; leq: number; n: number };

/** Params: [bucketSecs, hours] */
export const SERIES_SQL =
  `select date_bin(make_interval(secs => $1::int), ts, timestamptz '2000-01-01') as bucket,
          ${LEQ} as leq,
          max(peak_dbfs)::float8 as peak,
          count(*)::int as n
   from office_loudness
   where ts >= now() - make_interval(hours => $2::int)
   group by 1
   order by 1`;

/** Evenly spaced buckets across the window — the shape over time. */
export async function bucketedSeries(hours: number, bucketSecs: number): Promise<Bucket[]> {
  const rows = await db().query(SERIES_SQL, [bucketSecs, hours]);
  return rows as Bucket[];
}

/**
 * Hour of day by weekday. Bucketing by clock hour only means anything in a
 * fixed zone, so the caller passes one — `at time zone` is a bound parameter,
 * and an unknown zone name errors in Postgres rather than silently shifting.
 */
/** Params: [tz, hours] */
export const PROFILE_SQL =
  `select extract(isodow from ts at time zone $1)::int as dow,
          extract(hour   from ts at time zone $1)::int as hour,
          ${LEQ} as leq,
          count(*)::int as n
   from office_loudness
   where ts >= now() - make_interval(hours => $2::int)
   group by 1, 2
   order by 1, 2`;

export async function hourProfile(hours: number, tz: string): Promise<ProfileCell[]> {
  const rows = await db().query(PROFILE_SQL, [tz, hours]);
  return rows as ProfileCell[];
}

export type Coverage = { rows: number; first: string | null; last: string | null; silent: number };

/** Params: [hours] */
export const COVERAGE_SQL =
  `select count(*)::int as rows,
          min(ts) as first,
          max(ts) as last,
          count(*) filter (where leq_dbfs <= -99)::int as silent
   from office_loudness
   where ts >= now() - make_interval(hours => $1::int)`;

/** Row count, span, and the phantom-silence count worth keeping an eye on. */
export async function coverage(hours: number): Promise<Coverage> {
  const rows = (await db().query(COVERAGE_SQL, [hours])) as Coverage[];
  return rows[0] ?? { rows: 0, first: null, last: null, silent: 0 };
}
