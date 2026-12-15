-- Separate from Parts Log. One private catalogue per account; each stock
-- movement and its history event commit together as a versioned document.
create table public.parts_store_catalogues (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null check (revision > 0),
  stock jsonb not null check (
    jsonb_typeof(stock) = 'object'
    and stock ?& array['boxes','parts','history','next']
    and jsonb_typeof(stock->'boxes') = 'array'
    and jsonb_typeof(stock->'parts') = 'array'
    and jsonb_typeof(stock->'history') = 'array'
    and jsonb_typeof(stock->'next') = 'number'
    and octet_length(stock::text) <= 12000000
  )
);
alter table public.parts_store_catalogues enable row level security;
revoke all on table public.parts_store_catalogues from public, anon, authenticated;
grant select, insert on table public.parts_store_catalogues to authenticated;
grant update (stock, revision) on table public.parts_store_catalogues to authenticated;
create policy "Read own parts catalogue" on public.parts_store_catalogues
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own parts catalogue" on public.parts_store_catalogues
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own parts catalogue" on public.parts_store_catalogues
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
