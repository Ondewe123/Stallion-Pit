-- 20261204120000_procedure_step_images.sql
-- Lets a procedure step show a picture (e.g. a workshop-manual figure).
--
-- The pictures are third-party copyright (Renault MR manuals), so they live ONLY in a
-- private Storage bucket, never in this public repo. Objects are keyed
-- `{user_id}/{procedure_id}/{file}` and readable only by their owner (same owner-folder
-- pattern as 0014 documents). The app fetches short-lived signed URLs.
-- Additive only, idempotent.

alter table public.procedure_steps
  add column if not exists image_path    text,   -- object path in the `manual-pages` bucket
  add column if not exists image_caption text;   -- e.g. "MR 307 ch.31, fig. 97333R1"

insert into storage.buckets (id, name, public)
values ('manual-pages', 'manual-pages', false)
on conflict (id) do update set public = false;

drop policy if exists "owner read manual-pages"   on storage.objects;
drop policy if exists "owner write manual-pages"  on storage.objects;
drop policy if exists "owner update manual-pages" on storage.objects;
drop policy if exists "owner delete manual-pages" on storage.objects;
create policy "owner read manual-pages" on storage.objects for select to authenticated
  using (bucket_id = 'manual-pages' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "owner write manual-pages" on storage.objects for insert to authenticated
  with check (bucket_id = 'manual-pages' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "owner update manual-pages" on storage.objects for update to authenticated
  using (bucket_id = 'manual-pages' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "owner delete manual-pages" on storage.objects for delete to authenticated
  using (bucket_id = 'manual-pages' and (storage.foldername(name))[1] = auth.uid()::text);
