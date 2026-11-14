-- 20261114120000_procedures.sql
-- Procedures library: per-vehicle repair procedures imported from procedure.v1 files
-- (Haynes read-outs, WIS extracts), and runs of those procedures against snags.
-- Spec: docs/superpowers/specs/2026-11-14-procedures-library-design.md
-- Owner-scoped RLS (0017 pattern). Idempotent. Additive only.

create table if not exists public.procedures (
  id                  uuid primary key default gen_random_uuid(),
  vehicle_id          uuid not null references public.vehicles(id) on delete cascade,
  job_key             text not null,
  external_key        text not null,
  title               text not null,
  system              text,
  summary             text,
  difficulty          text,
  ipc_catalog_group   text,
  ipc_subgroup        text,
  specs               jsonb not null default '[]'::jsonb,
  tools               text[] not null default '{}',
  consumables         jsonb not null default '[]'::jsonb,
  sources             jsonb not null default '[]'::jsonb,
  status              text not null default 'draft' check (status in ('draft', 'checked')),
  format_version      text not null default 'procedure.v1',
  imported_at         timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  user_id             uuid not null references auth.users(id) default auth.uid(),
  created_at          timestamptz not null default now()
);
create unique index if not exists procedures_owner_external_key_idx on public.procedures (user_id, external_key);
create index if not exists procedures_vehicle_idx on public.procedures (vehicle_id, job_key);
alter table public.procedures enable row level security;

create table if not exists public.procedure_steps (
  id             uuid primary key default gen_random_uuid(),
  procedure_id   uuid not null references public.procedures(id) on delete cascade,
  step_no        integer not null,
  phase          text not null,
  text           text not null,
  caution        text,
  torque_nm      numeric,
  torque_item    text,
  measure_label  text,
  ipc_part_ids   uuid[] not null default '{}',
  part_numbers   text[] not null default '{}',
  source_ref     text,
  source_detail  text,
  verify         boolean not null default false,
  branch_note    text,
  edited_at      timestamptz,
  user_id        uuid not null references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create unique index if not exists procedure_steps_order_idx on public.procedure_steps (procedure_id, step_no);
alter table public.procedure_steps enable row level security;

create table if not exists public.procedure_parts (
  id             uuid primary key default gen_random_uuid(),
  procedure_id   uuid not null references public.procedures(id) on delete cascade,
  ipc_part_id    uuid references public.ipc_parts(id) on delete set null,
  part_number    text not null,
  name           text not null,
  quantity       numeric not null default 1,
  note           text,
  optional       boolean not null default false,
  user_id        uuid not null references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create index if not exists procedure_parts_procedure_idx on public.procedure_parts (procedure_id);
alter table public.procedure_parts enable row level security;

create table if not exists public.procedure_runs (
  id                     uuid primary key default gen_random_uuid(),
  procedure_id           uuid not null references public.procedures(id) on delete cascade,  -- app refuses to delete a procedure that has runs
  vehicle_id             uuid not null references public.vehicles(id) on delete cascade,
  snag_id                uuid references public.snags(id) on delete set null,
  work_order_id          uuid references public.work_orders(id) on delete set null,
  status                 text not null default 'planned' check (status in ('planned', 'in_progress', 'done', 'abandoned')),
  started_at             timestamptz,
  finished_at            timestamptz,
  odometer_km            numeric,
  outcome_note           text,
  procedure_updated_at   timestamptz,
  user_id                uuid not null references auth.users(id) default auth.uid(),
  created_at             timestamptz not null default now()
);
create index if not exists procedure_runs_procedure_idx on public.procedure_runs (procedure_id);
create index if not exists procedure_runs_snag_idx on public.procedure_runs (snag_id);
create index if not exists procedure_runs_vehicle_idx on public.procedure_runs (vehicle_id);
alter table public.procedure_runs enable row level security;

create table if not exists public.procedure_run_steps (
  id                  uuid primary key default gen_random_uuid(),
  run_id              uuid not null references public.procedure_runs(id) on delete cascade,
  step_no             integer not null,
  step_text_snapshot  text not null,
  phase_snapshot      text,
  -- detail copied at run start so a re-import never mixes new figures with old text
  caution_snapshot        text,
  torque_nm_snapshot      numeric,
  torque_item_snapshot    text,
  measure_label_snapshot  text,
  branch_note_snapshot    text,
  source_detail_snapshot  text,
  verify_snapshot         boolean not null default false,
  done_at             timestamptz,
  skipped             boolean not null default false,
  measured_value      text,
  note                text,
  client_updated_at   timestamptz,
  user_id             uuid not null references auth.users(id) default auth.uid(),
  created_at          timestamptz not null default now()
);
create unique index if not exists procedure_run_steps_run_step_idx on public.procedure_run_steps (run_id, step_no);
alter table public.procedure_run_steps enable row level security;

do $$
declare
  t text;
  tables text[] := array['procedures', 'procedure_steps', 'procedure_parts', 'procedure_runs', 'procedure_run_steps'];
begin
  foreach t in array tables loop
    execute format('drop policy if exists "%1$s owner select" on public.%1$I', t);
    execute format('drop policy if exists "%1$s owner insert" on public.%1$I', t);
    execute format('drop policy if exists "%1$s owner update" on public.%1$I', t);
    execute format('drop policy if exists "%1$s owner delete" on public.%1$I', t);
    execute format($f$create policy "%1$s owner select" on public.%1$I for select to authenticated using ((select auth.uid()) = user_id)$f$, t);
    execute format($f$create policy "%1$s owner insert" on public.%1$I for insert to authenticated with check ((select auth.uid()) = user_id)$f$, t);
    execute format($f$create policy "%1$s owner update" on public.%1$I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)$f$, t);
    execute format($f$create policy "%1$s owner delete" on public.%1$I for delete to authenticated using ((select auth.uid()) = user_id)$f$, t);
  end loop;
end $$;
