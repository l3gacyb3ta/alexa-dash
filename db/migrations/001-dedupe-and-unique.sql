-- Migration for a table created before office_loudness_ts_device_idx was UNIQUE.
-- Run once, in a transaction. Safe to skip on a fresh database.
--
-- Until this runs, retried batches (network blips, kiosk reloads) insert
-- duplicate windows, and ON CONFLICT in insertSamples has no index to target.

begin;

-- Keep one row per (ts, device). ctid is the physical row address, so this
-- picks an arbitrary survivor — fine, duplicates are identical measurements.
delete from office_loudness a
using office_loudness b
where a.ts = b.ts
  and a.device = b.device
  and a.ctid > b.ctid;

drop index if exists office_loudness_ts_idx;

-- Drop the target name too. CREATE UNIQUE INDEX IF NOT EXISTS will happily skip
-- an existing index of the same name even if that index is NOT unique, which
-- would leave ON CONFLICT (ts, device) with nothing to target — and it would
-- fail at ingest time rather than here.
drop index if exists office_loudness_ts_device_idx;

create unique index office_loudness_ts_device_idx
  on office_loudness (ts, device);

-- Fail loudly rather than let a silent skip surface later as broken ingestion.
do $$
begin
  if not exists (
    select 1
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    where c.relname = 'office_loudness_ts_device_idx'
      and i.indisunique
  ) then
    raise exception 'office_loudness_ts_device_idx exists but is not UNIQUE';
  end if;
end $$;

commit;

-- Sanity check afterwards — should return zero rows:
--   select ts, device, count(*) from office_loudness
--   group by 1, 2 having count(*) > 1;
