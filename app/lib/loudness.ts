// Shared vocabulary for the office loudness meter.
//
// Everything here is in dBFS — decibels relative to a full-scale sample (1.0).
// That is NOT dB SPL: it is uncalibrated, so the absolute numbers only mean
// something relative to each other on the same mic in the same spot. See the
// "Calibration" note in the README if you want real-world SPL values.

export type LoudnessSample = {
  /** ISO timestamp of the END of the averaging window. */
  ts: string;
  /** Energy-averaged level across the whole window (Leq). */
  leqDbfs: number;
  /** Loudest instantaneous peak seen anywhere in the window. */
  peakDbfs: number;
  /** Audio frames that went into the average — a sanity check on coverage. */
  frames: number;
};

/** Length of one averaging window. One row in the database per window. */
export const WINDOW_MS = 10_000;

/** How often we grab a block of samples out of the analyser. */
export const POLL_MS = 40;

/** Windows buffered client-side before a POST, so we hit the API once a minute. */
export const BATCH_SIZE = 6;

/** Windows held while the network is down, ~1h. Oldest are dropped past this. */
export const MAX_PENDING = 360;

/** Digital silence is -Infinity dB; clamp it so the DB never sees a NaN. */
export const DBFS_FLOOR = -100;

/** Amplitude (0..1) to dBFS. */
export function amplitudeToDbfs(amplitude: number): number {
  if (!(amplitude > 0)) return DBFS_FLOOR;
  return Math.max(DBFS_FLOOR, 20 * Math.log10(amplitude));
}

/**
 * Mean-square (average power) to dBFS.
 *
 * Averaging *power* and converting once at the end is what makes this an Leq —
 * the equivalent continuous level. Averaging the dB values themselves would
 * under-weight loud moments, because dB is logarithmic.
 */
export function powerToDbfs(meanSquare: number): number {
  if (!(meanSquare > 0)) return DBFS_FLOOR;
  return Math.max(DBFS_FLOOR, 10 * Math.log10(meanSquare));
}

/** Map a dBFS reading onto 0..100 for a bar. Quiet room ≈ -70, loud ≈ -15. */
export function meterPercent(dbfs: number, floor = -70, ceiling = -15): number {
  const pct = ((dbfs - floor) / (ceiling - floor)) * 100;
  return Math.min(100, Math.max(0, pct));
}
