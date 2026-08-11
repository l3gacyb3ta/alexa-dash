import Link from 'next/link';
import { bucketedSeries, coverage, hourProfile, type Bucket, type ProfileCell } from '@/app/lib/db';
import styles from './loudness.module.css';

// The office has one time zone; whoever is looking at the page might not be in
// it. Bucketing by clock hour is only meaningful in a fixed zone, so it is
// configuration rather than something read off the browser.
const TZ = process.env.LOUDNESS_TZ ?? 'UTC';

const RANGES = {
  '6h':  { hours: 6,   bucketSecs: 120,   label: 'last 6 hours',  text: '6 hours' },
  '24h': { hours: 24,  bucketSecs: 600,   label: 'last 24 hours', text: '24 hours' },
  '7d':  { hours: 168, bucketSecs: 3600,  label: 'last 7 days',   text: '7 days' },
  '30d': { hours: 720, bucketSecs: 14400, label: 'last 30 days',  text: '30 days' },
} as const;

type RangeKey = keyof typeof RANGES;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const RAMP_STEPS = 5;

// Always hit the database; a cached loudness chart is a stopped clock.
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Office loudness' };

function isRange(v: string | undefined): v is RangeKey {
  return v !== undefined && Object.prototype.hasOwnProperty.call(RANGES, v);
}

function fmt(iso: string, opts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour12: false, ...opts }).format(new Date(iso));
}
const stamp = (iso: string) =>
  fmt(iso, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Past a day, an axis labelled with clock times alone repeats itself. */
function axisTick(iso: string, range: RangeKey) {
  if (range === '6h' || range === '24h') return fmt(iso, { hour: '2-digit', minute: '2-digit' });
  if (range === '30d') return fmt(iso, { day: '2-digit', month: 'short' });
  return fmt(iso, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

// Fixed coordinate space: the server cannot measure the viewport, so the SVG
// scales as a unit rather than being laid out in pixels.
const VB = { w: 1000, h: 260, top: 16, right: 16, bottom: 32, left: 56 };

function Trend({ series, range }: { series: Bucket[]; range: RangeKey }) {
  if (series.length === 0) {
    return <p className={styles.note}>No readings in this window.</p>;
  }

  const plotW = VB.w - VB.left - VB.right;
  const plotH = VB.h - VB.top - VB.bottom;

  let lo = Math.floor(Math.min(...series.map((p) => p.leq))) - 1;
  let hi = Math.ceil(Math.max(...series.map((p) => p.leq))) + 1;
  // Keep at least 6 dB on the axis so a flat stretch is not magnified into drama.
  if (hi - lo < 6) {
    const mid = (hi + lo) / 2;
    lo = mid - 3;
    hi = mid + 3;
  }

  const t0 = new Date(series[0].bucket).getTime();
  const t1 = new Date(series[series.length - 1].bucket).getTime();
  const span = Math.max(1, t1 - t0);
  const x = (iso: string) => VB.left + ((new Date(iso).getTime() - t0) / span) * plotW;
  const y = (v: number) => VB.top + (1 - (v - lo) / (hi - lo)) * plotH;

  const ticks = [0, 1, 2, 3, 4].map((i) => lo + ((hi - lo) * i) / 4);
  const path = series
    .map((p, i) => `${i ? 'L' : 'M'}${x(p.bucket).toFixed(1)} ${y(p.leq).toFixed(1)}`)
    .join(' ');
  const bandW = plotW / series.length;
  const xTicks = [0, Math.floor(series.length / 2), series.length - 1];

  return (
    <>
      <div className={styles.plotFrame}>
        <svg
          className={styles.plot}
          viewBox={`0 0 ${VB.w} ${VB.h}`}
          role="img"
          aria-label={`Energy-averaged loudness, ${RANGES[range].label}`}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line className={styles.gridline} x1={VB.left} y1={y(v)} x2={VB.w - VB.right} y2={y(v)} />
              <text className={styles.tickLabel} x={VB.left - 8} y={y(v) + 5} textAnchor="end">
                {v.toFixed(0)}
              </text>
            </g>
          ))}
          {/* Unit sits above the top gridline; at the bottom it collides with
              the first x tick, which shares the same left edge. */}
          <text className={styles.tickLabel} x={VB.left} y={VB.top - 4}>dBFS</text>

          {xTicks.map((idx, j) => (
            <text
              key={idx}
              className={styles.tickLabel}
              x={x(series[idx].bucket)}
              y={VB.top + plotH + 18}
              textAnchor={j === 0 ? 'start' : j === 2 ? 'end' : 'middle'}
            >
              {axisTick(series[idx].bucket, range)}
            </text>
          ))}

          <path className={styles.trendLine} d={path} />

          {/* Hover targets carry a <title>, so the exact reading is available
              with no client JavaScript at all. */}
          {series.map((p) => (
            <rect
              key={p.bucket}
              className={styles.probeTarget}
              x={x(p.bucket) - bandW / 2}
              y={VB.top}
              width={Math.max(1, bandW)}
              height={plotH}
            >
              <title>
                {`${stamp(p.bucket)}\n${p.leq.toFixed(1)} dBFS (peak ${p.peak.toFixed(1)})\n${p.n} samples`}
              </title>
            </rect>
          ))}
        </svg>
      </div>
      <p className={styles.note}>
        {series.length} buckets of {RANGES[range].bucketSecs}s. Hover a column for the exact reading.
      </p>
    </>
  );
}

function Profile({ profile }: { profile: ProfileCell[] }) {
  const byKey = new Map(profile.map((c) => [`${c.dow}:${c.hour}`, c]));
  const levels = profile.map((c) => c.leq);
  const lo = levels.length ? Math.min(...levels) : 0;
  const hi = levels.length ? Math.max(...levels) : 0;
  const span = hi - lo;

  return (
    <>
      <div className={styles.profile}>
        <div className={styles.dayHeading} />
        {Array.from({ length: 24 }, (_, h) => (
          // Every third hour: 14px is the size floor and 24 labels will not fit.
          <div key={h} className={styles.hourHeading}>{h % 3 === 0 ? h : ''}</div>
        ))}

        {DAYS.map((day, i) => {
          const dow = i + 1;
          return (
            <div key={day} style={{ display: 'contents' }}>
              <div className={styles.dayHeading}>{day}</div>
              {Array.from({ length: 24 }, (_, h) => {
                const cell = byKey.get(`${dow}:${h}`);
                const hh = String(h).padStart(2, '0');
                if (!cell) {
                  return (
                    <div
                      key={h}
                      className={`${styles.hourCell} ${styles.hourCellEmpty}`}
                      title={`${day} ${hh}:00 — no readings`}
                    />
                  );
                }
                const bin = span > 0 ? Math.min(4, Math.floor(((cell.leq - lo) / span) * 5)) : 2;
                return (
                  <div
                    key={h}
                    className={styles.hourCell}
                    style={{ background: `var(--leq-${bin + 1})` }}
                    title={`${day} ${hh}:00 — ${cell.leq.toFixed(1)} dBFS, ${cell.n} samples`}
                  />
                );
              })}
            </div>
          );
        })}
      </div>

      {levels.length > 0 && (
        <div className={styles.rampKey}>
          <span className={styles.rampBound}>{lo.toFixed(0)}</span>
          {Array.from({ length: RAMP_STEPS }, (_, i) => (
            <span key={i} className={styles.rampStep} style={{ background: `var(--leq-${i + 1})` }} />
          ))}
          <span className={styles.rampBound}>{hi.toFixed(0)} dBFS</span>
          <span className={`${styles.rampStep} ${styles.hourCellEmpty} ${styles.rampGap}`} />
          <span className={styles.rampBound}>no readings</span>
        </div>
      )}
      <p className={styles.note}>
        Clock hours in {TZ}. Each cell energy-averages every reading that fell in that hour
        across the window.
      </p>
    </>
  );
}

export default async function LoudnessDashboard({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const raw = Array.isArray(params.range) ? params.range[0] : params.range;
  const range: RangeKey = isRange(raw) ? raw : '24h';
  const spec = RANGES[range];

  let series: Bucket[] = [];
  let profile: ProfileCell[] = [];
  let cover = { rows: 0, first: null as string | null, last: null as string | null, silent: 0 };
  let failure: string | null = null;

  try {
    [series, profile, cover] = await Promise.all([
      bucketedSeries(spec.hours, spec.bucketSecs),
      hourProfile(spec.hours, TZ),
      coverage(spec.hours),
    ]);
  } catch (e) {
    console.error('loudness dashboard query failed', e);
    failure = e instanceof Error ? e.message : 'unknown error';
  }

  const figures: [string, string][] = [
    ['Readings', cover.rows.toLocaleString()],
    ['Window', spec.label],
    ['Bucket', spec.bucketSecs >= 3600 ? `${spec.bucketSecs / 3600} h` : `${spec.bucketSecs / 60} min`],
    ['First', cover.first ? stamp(cover.first) : '—'],
    ['Last', cover.last ? stamp(cover.last) : '—'],
    ['Zero-signal readings', `${cover.silent.toLocaleString()}${cover.silent > 0 ? '  (at or below -99 dBFS)' : ''}`],
  ];

  return (
    <div className={styles.report}>
      <div className={styles.sheet}>
        <h1 className={styles.title}>Office loudness</h1>
        <p className={styles.standfirst}>
          Energy-averaged sound level from the panel microphone, one reading per ten seconds.
          Values are dBFS and uncalibrated — comparable against each other over time, not
          absolute sound pressure.
        </p>

        <nav className={styles.rangePicker} aria-label="Time range">
          {(Object.keys(RANGES) as RangeKey[]).map((key) => (
            <Link
              key={key}
              href={`/loudness-dashboard?range=${key}`}
              className={`${styles.rangeChoice} ${key === range ? styles.rangeChosen : ''}`}
              aria-current={key === range ? 'page' : undefined}
            >
              {RANGES[key].text}
            </Link>
          ))}
        </nav>

        {failure ? (
          <p className={styles.failure}>
            Could not read the loudness table: {failure}
          </p>
        ) : (
          <>
            <table className={styles.figures}>
              <caption className={styles.note} style={{ marginTop: 0 }}>Coverage</caption>
              <tbody>
                {figures.map(([k, v]) => (
                  <tr key={k}>
                    <th scope="row">{k}</th>
                    <td>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <section className={styles.section}>
              <h2 className={styles.heading}>Level over time</h2>
              <Trend series={series} range={range} />
            </section>

            <section className={styles.section}>
              <h2 className={styles.heading}>Hour of day by weekday</h2>
              <Profile profile={profile} />
            </section>

            <section className={styles.section}>
              <h2 className={styles.heading}>Readings</h2>
              <p className={styles.note}>
                {series.length === 0
                  ? 'No buckets in this window.'
                  : `All ${series.length} buckets, oldest first — the same numbers as the chart above.`}
              </p>
              <div className={styles.readingsPane}>
                <table className={styles.readings}>
                  <thead>
                    <tr>
                      <th>Bucket start</th><th>Leq dBFS</th><th>Peak dBFS</th><th>Samples</th>
                    </tr>
                  </thead>
                  <tbody>
                    {series.map((p) => (
                      <tr key={p.bucket}>
                        <td>{stamp(p.bucket)}</td>
                        <td>{p.leq.toFixed(1)}</td>
                        <td>{p.peak.toFixed(1)}</td>
                        <td>{p.n}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        <p className={styles.edition}>
          rendered {stamp(new Date().toISOString())} · {cover.rows.toLocaleString()} readings ·
          range {range} · buckets of {spec.bucketSecs}s · zone {TZ} · office_loudness
        </p>
      </div>
    </div>
  );
}
