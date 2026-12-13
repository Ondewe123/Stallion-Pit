-- Reference library of fault code meanings (VW workshop tables and other sources).
create table if not exists public.dtc_library (
  id           uuid primary key default gen_random_uuid(),
  code         text not null,
  alt_code     text,
  system       text,
  meaning      text not null,
  causes       text,
  fix          text,
  source       text not null,
  source_model text,
  source_ref   text,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at   timestamptz not null default now()
);
create index if not exists dtc_library_code_idx on public.dtc_library (code);
create index if not exists dtc_library_alt_code_idx on public.dtc_library (alt_code);
alter table public.dtc_library enable row level security;
create policy "dtc_library owner select" on public.dtc_library for select to authenticated using ((select auth.uid()) = user_id);
create policy "dtc_library owner insert" on public.dtc_library for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "dtc_library owner update" on public.dtc_library for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "dtc_library owner delete" on public.dtc_library for delete to authenticated using ((select auth.uid()) = user_id);
