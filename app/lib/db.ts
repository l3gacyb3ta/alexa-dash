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
