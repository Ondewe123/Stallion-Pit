-- 20261217170000_fuel_photos.sql
-- Batch 2 of photo fuel logging: odometer photos taken at the pump.
--
--  * fuel_photos         one row per uploaded photo: car, when it was taken, where,
--                        the odometer reading (read by the read-odometer function or typed)
--  * bucket fuel-photos  private, objects keyed {user_id}/{photo_id}.jpg
--  * match_fuel_photos() pairs each read photo with the car's one Fin fuel payment made
--                        within 5 minutes of it and logs the fill; photos with no payment
--                        keep their reading and are retried on every call (the payment
--                        may arrive later); unclear ones are left for the person to check
--  * log_fuel_photo()    logs a fill from a photo and a payment the person picked
--
-- SECURITY INVOKER throughout: the caller's RLS on fuel_photos, fuel_logs, vehicles and
-- Fin's own fin.transactions (owner_id = auth.uid()) applies. Fin is only read.
-- Idempotent. Additive only.

create table if not exists public.fuel_photos (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users(id) default auth.uid(),
  vehicle_id         uuid not null references public.vehicles(id) on delete cascade,
  storage_path       text not null,
  content_hash       text,
  taken_at           timestamptz,
  time_source        text check (time_source in ('exif', 'file', 'camera', 'manual')),
  latitude           numeric(9,6),
  longitude          numeric(9,6),
  odometer_km        numeric,
  read_status        text not null default 'pending'
                     check (read_status in ('pending', 'read', 'unreadable', 'failed', 'typed')),
  read_note          text,
  status             text not null default 'new'
                     check (status in ('new', 'matched', 'waiting_payment', 'check')),
  status_note        text,
  fin_transaction_id uuid,
  fuel_log_id        uuid references public.fuel_logs(id) on delete set null,
  created_at         timestamptz not null default now()
);
create unique index if not exists fuel_photos_hash_uidx on public.fuel_photos (user_id, content_hash) where content_hash is not null;
create unique index if not exists fuel_photos_fin_tx_uidx on public.fuel_photos (fin_transaction_id) where fin_transaction_id is not null;
create index if not exists fuel_photos_vehicle_idx on public.fuel_photos (vehicle_id, taken_at desc);
alter table public.fuel_photos enable row level security;

drop policy if exists "fuel_photos owner select" on public.fuel_photos;
drop policy if exists "fuel_photos owner insert" on public.fuel_photos;
drop policy if exists "fuel_photos owner update" on public.fuel_photos;
drop policy if exists "fuel_photos owner delete" on public.fuel_photos;
create policy "fuel_photos owner select" on public.fuel_photos for select to authenticated using ((select auth.uid()) = user_id);
create policy "fuel_photos owner insert" on public.fuel_photos for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "fuel_photos owner update" on public.fuel_photos for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "fuel_photos owner delete" on public.fuel_photos for delete to authenticated using ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public)
values ('fuel-photos', 'fuel-photos', false)
on conflict (id) do nothing;
drop policy if exists "owner read fuel-photos"   on storage.objects;
drop policy if exists "owner write fuel-photos"  on storage.objects;
drop policy if exists "owner delete fuel-photos" on storage.objects;
create policy "owner read fuel-photos" on storage.objects for select
  using (bucket_id = 'fuel-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "owner write fuel-photos" on storage.objects for insert
  with check (bucket_id = 'fuel-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "owner delete fuel-photos" on storage.objects for delete
  using (bucket_id = 'fuel-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Odometer sanity against the car's other readings (fills and matched photos).
-- Returns null when the reading fits, else a short reason.
create or replace function public.fuel_photo_odometer_problem(p_vehicle uuid, p_day date, p_km numeric, p_photo uuid)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  prev_km numeric; prev_day date; next_km numeric;
begin
  select r.km, r.d into prev_km, prev_day from (
    select f.odometer_km as km, f.logged_at as d from public.fuel_logs f where f.vehicle_id = p_vehicle and f.logged_at <= p_day
    union all
    select p.odometer_km, (p.taken_at at time zone 'Africa/Nairobi')::date from public.fuel_photos p
      where p.vehicle_id = p_vehicle and p.id <> p_photo and p.odometer_km is not null and p.status in ('matched', 'waiting_payment')
        and p.fuel_log_id is null and (p.taken_at at time zone 'Africa/Nairobi')::date <= p_day
  ) r order by r.d desc, r.km desc limit 1;
  select min(f.odometer_km) into next_km from public.fuel_logs f where f.vehicle_id = p_vehicle and f.logged_at > p_day;

  if prev_km is not null and p_km < prev_km then
    return 'Reading ' || p_km || ' km is lower than the earlier ' || prev_km || ' km';
  end if;
  if next_km is not null and p_km > next_km then
    return 'Reading ' || p_km || ' km is higher than the later ' || next_km || ' km';
  end if;
  if prev_km is not null and (p_km - prev_km) / greatest(1, p_day - prev_day) > 500 then
    return 'Jump of ' || (p_km - prev_km) || ' km in ' || greatest(1, p_day - prev_day) || ' days';
  end if;
  return null;
end;
$$;

-- Create the fill for one photo + one payment. Returns the new fuel_logs id.
create or replace function public.log_fuel_photo(p_photo uuid, p_transaction uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ph record; tx record; price numeric; log_id uuid; paid_on date;
begin
  select * into ph from public.fuel_photos where id = p_photo;
  if ph.id is null then raise exception 'photo not found'; end if;
  if ph.odometer_km is null then raise exception 'photo has no odometer reading'; end if;
  if ph.fuel_log_id is not null then return ph.fuel_log_id; end if;

  select t.id, t.amount_kes, t.occurred_at, coalesce(pp.clean_name, t.payee_raw) as payee
    into tx
  from fin.transactions t
  join public.vehicles v on v.fin_fuel_category_id = t.category_id and v.id = ph.vehicle_id
  left join fin.payees pp on pp.id = t.payee_id
  where t.id = p_transaction
    and not exists (select 1 from public.fuel_logs f where f.fin_transaction_id = t.id)
    and not exists (select 1 from public.fin_fuel_not_fuel x where x.transaction_id = t.id);
  if tx.id is null then raise exception 'payment not available for this car'; end if;

  paid_on := (tx.occurred_at at time zone 'Africa/Nairobi')::date;
  select fp.price_per_litre_kes into price from public.fuel_prices fp
    where fp.region = 'Nairobi' and fp.grade = 'super' and fp.effective_from <= paid_on
    order by fp.effective_from desc limit 1;
  if price is null then raise exception 'no pump price known for %', paid_on; end if;

  insert into public.fuel_logs (user_id, vehicle_id, logged_at, odometer_km, total_cost_kes, price_per_litre_kes,
                                volume_litres, is_partial, station, notes, fin_transaction_id)
  values (ph.user_id, ph.vehicle_id, paid_on, ph.odometer_km, tx.amount_kes, price,
          round(tx.amount_kes / price, 3), true, left(tx.payee, 120),
          'From odometer photo + Fin payment; litres from the published pump price', tx.id)
  returning id into log_id;

  update public.fuel_photos
     set fuel_log_id = log_id, fin_transaction_id = tx.id, status = 'matched', status_note = null
   where id = p_photo;
  return log_id;
end;
$$;

-- Match every read, unmatched photo. Returns how many fills were logged.
create or replace function public.match_fuel_photos()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ph record; n_cand integer; cand uuid; problem text; logged integer := 0;
begin
  if to_regclass('fin.transactions') is null then return 0; end if;
  perform public.link_fin_fuel_payments();
  for ph in
    select * from public.fuel_photos
    where fuel_log_id is null and odometer_km is not null and taken_at is not null
      and status <> 'check'
    order by taken_at
  loop
    problem := public.fuel_photo_odometer_problem(ph.vehicle_id, (ph.taken_at at time zone 'Africa/Nairobi')::date, ph.odometer_km, ph.id);
    if problem is not null then
      update public.fuel_photos set status = 'check', status_note = problem where id = ph.id;
      continue;
    end if;

    select count(*), min(t.id::text)::uuid into n_cand, cand
    from fin.transactions t
    join public.vehicles v on v.fin_fuel_category_id = t.category_id and v.id = ph.vehicle_id
    where t.is_expense
      and abs(extract(epoch from (t.occurred_at - ph.taken_at))) <= 300
      and not exists (select 1 from public.fuel_logs f where f.fin_transaction_id = t.id)
      and not exists (select 1 from public.fin_fuel_not_fuel x where x.transaction_id = t.id);

    if n_cand = 1 then
      perform public.log_fuel_photo(ph.id, cand);
      logged := logged + 1;
    elsif n_cand = 0 then
      update public.fuel_photos set status = 'waiting_payment',
        status_note = 'No Fin fuel payment within 5 minutes yet' where id = ph.id;
    else
      update public.fuel_photos set status = 'check',
        status_note = n_cand || ' Fin fuel payments within 5 minutes; pick one' where id = ph.id;
    end if;
  end loop;
  return logged;
end;
$$;

revoke all on function public.fuel_photo_odometer_problem(uuid, date, numeric, uuid) from public, anon;
revoke all on function public.log_fuel_photo(uuid, uuid) from public, anon;
revoke all on function public.match_fuel_photos() from public, anon;
grant execute on function public.fuel_photo_odometer_problem(uuid, date, numeric, uuid) to authenticated;
grant execute on function public.log_fuel_photo(uuid, uuid) to authenticated;
grant execute on function public.match_fuel_photos() to authenticated;
