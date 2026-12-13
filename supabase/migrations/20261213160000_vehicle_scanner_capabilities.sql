-- What the owner's diagnostic scanner can and can't do on each vehicle.
-- Shape: { "tool": text, "verdict": "works" | "maybe" | "no", "verdict_label": text,
--          "rows": [ { "label": text, "text": text } ], "source": text, "checked": "YYYY-MM-DD" }
-- Shown as the Scanner section on the Fleet page vehicle detail. Written by Claude, not edited in the form.
-- Additive only.
alter table public.vehicles
  add column if not exists scanner_capabilities jsonb;
