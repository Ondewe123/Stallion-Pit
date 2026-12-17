-- 20261217150000_fin_fuel_payments.sql
-- Batch 1 of photo fuel logging: show fuel payments from the finance app ("fin" schema,
-- same Supabase project) in the Fuel log, and stop them being counted twice.
--
--  * fuel_prices           monthly published pump price (litres = amount / price)
--  * vehicles.fin_fuel_*   which finance category is this car's fuel, and from which day
--                          an unmatched payment counts as a fill waiting for its photo
--  * fuel_logs.fin_transaction_id  links a fill to the payment it was paid with
--  * fin_fuel_payments()   links hand-typed fills to their payments, then returns the
--                          payments that have no fill yet
--
-- Read-only towards fin: nothing in the fin schema is changed. Both functions are
-- SECURITY INVOKER, so the caller's own RLS on fin.transactions (owner_id = auth.uid())
-- and on fuel_logs/vehicles still applies. Idempotent. Additive only.

create table if not exists public.fuel_prices (
  id                  uuid primary key default gen_random_uuid(),
  effective_from      date not null,
  region              text not null default 'Nairobi',
  grade               text not null default 'super',
  price_per_litre_kes numeric(8,2) not null check (price_per_litre_kes > 0),
  source              text,
  created_at          timestamptz not null default now(),
  unique (region, grade, effective_from)
);
alter table public.fuel_prices enable row level security;
drop policy if exists "fuel_prices read" on public.fuel_prices;
create policy "fuel_prices read" on public.fuel_prices for select to authenticated using (true);

-- EPRA maximum pump prices, Nairobi super petrol (each cycle runs 15th to 14th).
insert into public.fuel_prices (effective_from, price_per_litre_kes, source) values
  ('2026-09-15', 214.03, 'EPRA review, Sep 2026 (unchanged)'),
  ('2026-10-15', 226.96, 'EPRA review, Oct 2026'),
  ('2026-11-15', 226.96, 'EPRA review, Nov 2026 (Dec cut was 3.00 from 226.96)'),
  ('2026-12-15', 223.96, 'EPRA review, Dec 2026')
on conflict (region, grade, effective_from) do nothing;

alter table public.vehicles add column if not exists fin_fuel_category_id uuid;
alter table public.vehicles add column if not exists fin_fuel_from date;

alter table public.fuel_logs add column if not exists fin_transaction_id uuid;
create unique index if not exists fuel_logs_fin_transaction_uidx
  on public.fuel_logs (fin_transaction_id) where fin_transaction_id is not null;

-- Link unlinked fills to unlinked fuel payments of the same car: same amount (to the
-- shilling), fill date within one day of the payment's Nairobi date, nearest first,
-- one to one. Returns how many fills were linked.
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

-- Fuel payments that no fill accounts for yet (after linking any new matches).
create or replace function public.fin_fuel_payments()
returns table (
  transaction_id uuid,
  vehicle_id     uuid,
  occurred_at    timestamptz,
  paid_on        date,
  amount_kes     numeric,
  payee          text,
  mpesa_ref      text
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
           t.mpesa_ref
    from fin.transactions t
    join public.vehicles v on v.fin_fuel_category_id = t.category_id
    left join fin.payees p on p.id = t.payee_id
    where t.is_expense
      and not exists (select 1 from public.fuel_logs f where f.fin_transaction_id = t.id)
    order by t.occurred_at desc;
end;
$$;

revoke all on function public.link_fin_fuel_payments() from public, anon;
revoke all on function public.fin_fuel_payments() from public, anon;
grant execute on function public.link_fin_fuel_payments() to authenticated;
grant execute on function public.fin_fuel_payments() to authenticated;
