-- 20261217160000_fin_fuel_not_fuel.sql
-- "Not fuel" marks for Fin payments filed under a car's fuel category by mistake.
-- Stored here, never in fin: Stallion Pit only reads the finance app. A marked payment
-- is neither linked to a fill nor counted; deleting the mark (Undo) brings it back.
-- Owner-scoped RLS. Idempotent. Additive only.

create table if not exists public.fin_fuel_not_fuel (
  transaction_id uuid primary key,
  user_id        uuid not null references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
alter table public.fin_fuel_not_fuel enable row level security;
drop policy if exists "fin_fuel_not_fuel owner select" on public.fin_fuel_not_fuel;
drop policy if exists "fin_fuel_not_fuel owner insert" on public.fin_fuel_not_fuel;
drop policy if exists "fin_fuel_not_fuel owner delete" on public.fin_fuel_not_fuel;
create policy "fin_fuel_not_fuel owner select" on public.fin_fuel_not_fuel for select to authenticated using ((select auth.uid()) = user_id);
create policy "fin_fuel_not_fuel owner insert" on public.fin_fuel_not_fuel for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "fin_fuel_not_fuel owner delete" on public.fin_fuel_not_fuel for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function public.link_fin_fuel_payments()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r   record;
  lid uuid;
  n   integer := 0;
begin
  if to_regclass('fin.transactions') is null then return 0; end if;
  for r in
    select t.id, t.amount_kes, t.occurred_at,
           (t.occurred_at at time zone 'Africa/Nairobi')::date as paid_on,
           v.id as vehicle_id
    from fin.transactions t
    join public.vehicles v on v.fin_fuel_category_id = t.category_id
    where t.is_expense
      and not exists (select 1 from public.fuel_logs f where f.fin_transaction_id = t.id)
      and not exists (select 1 from public.fin_fuel_not_fuel x where x.transaction_id = t.id)
    order by t.occurred_at
  loop
    select f.id into lid
    from public.fuel_logs f
    where f.vehicle_id = r.vehicle_id
      and f.fin_transaction_id is null
      and round(f.total_cost_kes) = round(r.amount_kes)
      and f.logged_at between r.paid_on - 1 and r.paid_on + 1
    order by abs(f.logged_at - r.paid_on), abs(extract(epoch from (f.created_at - r.occurred_at)))
    limit 1;
    if lid is not null then
      update public.fuel_logs set fin_transaction_id = r.id where id = lid;
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- Return type gains not_fuel, so drop and recreate.
drop function if exists public.fin_fuel_payments();
create function public.fin_fuel_payments()
returns table (
  transaction_id uuid,
  vehicle_id     uuid,
  occurred_at    timestamptz,
  paid_on        date,
  amount_kes     numeric,
  payee          text,
  mpesa_ref      text,
  not_fuel       boolean
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if to_regclass('fin.transactions') is null then return; end if;
  perform public.link_fin_fuel_payments();
  return query
    select t.id, v.id, t.occurred_at,
           (t.occurred_at at time zone 'Africa/Nairobi')::date,
           t.amount_kes,
           coalesce(p.clean_name, t.payee_raw),
           t.mpesa_ref,
           exists (select 1 from public.fin_fuel_not_fuel x where x.transaction_id = t.id)
    from fin.transactions t
    join public.vehicles v on v.fin_fuel_category_id = t.category_id
    left join fin.payees p on p.id = t.payee_id
    where t.is_expense
      and not exists (select 1 from public.fuel_logs f where f.fin_transaction_id = t.id)
    order by t.occurred_at desc;
end;
$$;

revoke all on function public.fin_fuel_payments() from public, anon;
grant execute on function public.fin_fuel_payments() to authenticated;
