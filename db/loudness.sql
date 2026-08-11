-- Office loudness logging. Run this once against your Neon database.
--
-- Sizing, so this doesn't quietly eat a 0.5 GB Neon project:
--   one row per 10s window = 8,640 rows/day = ~3.15M rows/year
--   ~60 B heap + ~30 B index  = ~90 B/row
--   => ~285 MB/year of raw 10s data.
-- That fits for well over a year, but not two. The rollup at the bottom keeps
-- it flat; schedule it once you've decided how much raw resolution you want.

create table if not exists office_loudness (
  ts         timestamptz not null,
  device     text        not null,
  leq_dbfs   real        not null,  -- energy-averaged level over the window
  peak_dbfs  real        not null,  -- loudest instant in the window
  frames     integer     not null   -- audio frames averaged; coverage check
);

-- Single index, and it is UNIQUE: a retried batch (network blip, kiosk reload)
-- legitimately resends windows already stored, and without this the duplicates
-- land silently and skew every average in Metabase. Leading on ts also serves
-- the range queries, so one index covers both jobs.
create unique index if not exists office_loudness_ts_device_idx
  on office_loudness (ts, device);


-- ---------------------------------------------------------------------------
-- Retention + rollup (optional, run on a schedule once raw data gets big)
-- ---------------------------------------------------------------------------
-- Collapses anything older than 14 days into one row per minute, which drops
-- the long-run cost to ~47 MB/year while keeping the shape of the day intact.

create table if not exists office_loudness_minute (
  ts         timestamptz not null,
  device     text        not null,
  leq_dbfs   real        not null,
  peak_dbfs  real        not null,
  windows    smallint    not null   -- 10s windows folded into this minute
);

create index if not exists office_loudness_minute_ts_idx
  on office_loudness_minute (ts desc);

-- Averaging dB directly would under-weight loud moments, so convert back to
-- power, average, and convert to dB once — same reasoning as the Leq itself.
insert into office_loudness_minute (ts, device, leq_dbfs, peak_dbfs, windows)
select
  date_trunc('minute', ts),
  device,
  (10 * log(10::numeric, avg(power(10::numeric, (leq_dbfs / 10.0)::numeric))))::real,
  max(peak_dbfs),
  count(*)::smallint
from office_loudness
where ts < now() - interval '14 days'
group by 1, 2;

delete from office_loudness where ts < now() - interval '14 days';
