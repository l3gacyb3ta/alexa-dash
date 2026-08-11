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

create unique index if not exists office_loudness_ts_device_idx
  on office_loudness (ts, device);

commit;

-- Sanity check afterwards — should return zero rows:
--   select ts, device, count(*) from office_loudness
--   group by 1, 2 having count(*) > 1;
