-- 20261212120000_known_faults.sql
-- Known faults: model-wide problems other owners report (forums, bulletins), kept per car
-- so they can be checked against that car's own snags. Owner-scoped RLS (procedures pattern).
-- Idempotent. Additive only.

create table if not exists public.known_faults (
  id             uuid primary key default gen_random_uuid(),
  vehicle_id     uuid not null references public.vehicles(id) on delete cascade,
  title          text not null,
  system         text,
  symptoms       text,
  causes         text,            -- ranked suspects, one per line
  fix            text,            -- the fix that worked for owners
  part_numbers   text[] not null default '{}',
  cost_note      text,
  reports        text,            -- how many owners report it / how common
  confidence     text not null default 'Low' check (confidence in ('High', 'Medium', 'Low', 'Inference')),
  status         text not null default 'Watch' check (status in ('Watch', 'Suspected', 'Confirmed', 'Ruled out')),
  review_status  text not null default 'draft' check (review_status in ('draft', 'checked')),
  sources        jsonb not null default '[]'::jsonb,   -- [{ "label": "...", "url": "..." }]
  snag_id        uuid references public.snags(id) on delete set null,
  procedure_ids  uuid[] not null default '{}',
  notes          text,
  user_id        uuid not null references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists known_faults_vehicle_idx on public.known_faults (vehicle_id, system);
create index if not exists known_faults_snag_idx on public.known_faults (snag_id);
alter table public.known_faults enable row level security;

drop policy if exists "known_faults owner select" on public.known_faults;
drop policy if exists "known_faults owner insert" on public.known_faults;
drop policy if exists "known_faults owner update" on public.known_faults;
drop policy if exists "known_faults owner delete" on public.known_faults;
create policy "known_faults owner select" on public.known_faults for select to authenticated using ((select auth.uid()) = user_id);
create policy "known_faults owner insert" on public.known_faults for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "known_faults owner update" on public.known_faults for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "known_faults owner delete" on public.known_faults for delete to authenticated using ((select auth.uid()) = user_id);
