-- Option codes the owner has confirmed the vehicle does NOT have.
-- Codes in neither option_codes nor option_codes_absent are unknown ("not sure"),
-- and parts that depend on them stay shown normally.
-- Additive only. Applied to the live project on 2026-12-07.
alter table public.vehicles
  add column if not exists option_codes_absent text[] not null default '{}';
