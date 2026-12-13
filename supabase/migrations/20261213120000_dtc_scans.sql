-- 20261213120000_dtc_scans.sql
-- Scan sessions for the DTC Log: one row per scanner report (date, scanner, link to the
-- original report and a saved text copy), with dtc_codes.scan_id grouping its codes.
-- Owner-scoped RLS. Idempotent. Additive only.

create table if not exists public.dtc_scans (
  id             uuid primary key default gen_random_uuid(),
  vehicle_id     uuid not null references public.vehicles(id) on delete cascade,
  scanned_at     timestamptz not null,
  scanner        text,
  report_url     text,
  report_text    text,
  odometer_km    numeric,
  notes          text,
  user_id        uuid not null references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create index if not exists dtc_scans_vehicle_idx on public.dtc_scans (vehicle_id, scanned_at desc);
alter table public.dtc_scans enable row level security;

alter table public.dtc_codes add column if not exists scan_id uuid references public.dtc_scans(id) on delete set null;
create index if not exists dtc_codes_scan_idx on public.dtc_codes (scan_id);

drop policy if exists "dtc_scans owner select" on public.dtc_scans;
drop policy if exists "dtc_scans owner insert" on public.dtc_scans;
drop policy if exists "dtc_scans owner update" on public.dtc_scans;
drop policy if exists "dtc_scans owner delete" on public.dtc_scans;
create policy "dtc_scans owner select" on public.dtc_scans for select to authenticated using ((select auth.uid()) = user_id);
create policy "dtc_scans owner insert" on public.dtc_scans for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "dtc_scans owner update" on public.dtc_scans for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "dtc_scans owner delete" on public.dtc_scans for delete to authenticated using ((select auth.uid()) = user_id);
