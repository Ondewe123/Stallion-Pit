# Procedures Library — Design

**Date:** 2026-11-14 · **Status:** Draft for approval · **Vehicle in scope first:** 1996 Mercedes C180 (W202, M111, VIN `ADB2020186F450004`, right-hand drive)

## 1. Intent and why

Chris wants to find out whether Stallion Pit is worth using for real repair work. The test is three open snags on the Mercedes, each carried from snag to finished job inside the app:

| Snag | Symptom (Chris's words, summarised) |
|---|---|
| Starter | Overhauled a few weeks ago; when the engine is hot the starter spins but does not engage. Chris suspects the grease he used on the Bendix/solenoid and wants to clean it out and refit. |
| Seatbelt | Left (co-driver) front buckle does not latch. |
| Parking brake | One rear side tightens while the other loosens on adjustment; Chris suspects adjusters swapped or reversed at the last service. |

The app already links snags to IPC parts and job cards, but has **nowhere to hold repair steps**. Chris owns both a Haynes manual and Mercedes WIS. WIS is hard to use because it covers every Mercedes for decades; the long-term aim is "our own WIS, targeted at my car only". This design is the first piece: a **procedures library** that both sources feed through **one import format**.

## 2. Goals

1. Store a repair procedure per job for a vehicle: numbered steps grouped by phase, with tools, consumables, cautions, torque/spec values, linked IPC parts, and **a source citation on every step**.
2. Run a procedure against a snag (and optionally a work order) on the phone in the garage: tick each step, record a measured value or note, see progress, finish.
3. Import procedures from a JSON file in a fixed format (`procedure.v1`), produced either by Claude reading Haynes photos or by the WIS computer-use extractor.
4. Make unverified content obvious: any step, torque or spec not confirmed against a source is flagged "verify" in the UI.
5. Ship with the first real procedure: **Mercedes parking brake — check and adjust (with shoe strip as fallback)**, from Haynes Chapter 9.

## 3. Non-goals (this release)

- Starter and seatbelt-buckle procedures. They arrive later through the WIS extractor (next piece of work), imported through this same format.
- A WIS-style browser of the whole car (chapters, wiring, every job). This release holds procedures one job at a time.
- In-app authoring from scratch. Procedures are created by import; the app only allows light edits (see §6.4).
- Showing manual page photos in the app. The photos stay in the local `Manuals/` folder.
- Side-by-side comparison of a Haynes and a WIS version of the same job. Both are stored and listed under the same job; comparing them is a later feature.
- Polo procedures. The tables are per-vehicle so the Polo works later, but no Polo content now.

## 4. Anti-goals (would be a failure even if it works)

- A figure shown as fact that came from nowhere. Every torque/spec needs a source reference or a visible "verify" flag.
- Copyrighted manual text or page images committed to git or published. The app stores Chris's own summarised steps with citations, private to his account (owner RLS). Raw photos and extracts stay in `D:\stallion-pit\Manuals\` (gitignored).
- Re-importing a procedure wipes the record of a run already done on the car.
- Breaking existing snag, work-order, IPC or backup flows.
- A runner that is fiddly on a phone with greasy hands: small tap targets, tiny text, or losing ticks on a flaky connection.

## 5. Constraints

- Stack as-is: React 19 + Vite, Supabase (Postgres + RLS), no backend. Client-side only.
- Every new table follows the owner-RLS pattern: `user_id uuid default auth.uid()`, four owner policies (see `0017_ipc_catalog.sql`).
- New tables must be added to the in-app Backup/Restore plan (`src/lib/backup.js` DELETE_ORDER / RESTORE_ORDER) and the CLI `scripts/backup.mjs`.
- Every Supabase write checks `error`; list views use a `listError` banner (project rule from 2026-10-18).
- Dates via `localToday()` from `src/lib/dates.js`, never `toISOString().split('T')[0]`.
- No GENERATED or trigger-maintained columns in insert/update payloads.
- Chris uses laptop, iPad (Safari) and an Infinix Android phone. Feature-detect browser APIs; guard every async handler with try/catch/finally.
- Chris verifies on Vercel (https://stallion-pit.vercel.app) from his phone, so the runner must work there. Nothing is pushed until he has checked it.
- Migration numbering: check the live `supabase_migrations` and every branch before picking a number. Several branches/worktrees exist (`feat/polo-parts-orders` adds 0023).
- Git worktree on drive E (Chris's standing rule: never C).
- No new npm dependencies.

## 6. Design

### 6.1 Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **A. Procedures library** — own tables, a runner, a JSON import format | New tables and a page, but reusable for every future job and both sources | **Chosen** (Chris picked it) |
| B. Steps typed into the snag's "corrective action" text | Nothing to build, but steps can't be ticked, cited or reused; only tests what exists | Rejected |
| C. Full manual section (chapters, many procedures, document links) | Closest to "own WIS", but far bigger than three snags need; better built once the format is proven | Deferred |

Within A, the source pipeline: **one import format** shared by the Haynes reader and the WIS extractor (chosen), rather than separate importers per source. That way the WIS work only has to produce the same file.

### 6.2 Data model (new tables, owner-RLS)

**`procedures`** — one job, from one source.
- `vehicle_id` (FK vehicles, cascade), `job_key` (text, e.g. `parking-brake-adjust`; groups the Haynes and WIS versions of the same job), `external_key` (text, unique per user; e.g. `haynes:w202:ch9:s13`, the re-import identity)
- `title`, `system` (free text, e.g. "Brakes"), `summary`, `difficulty` (text; Haynes uses 1–5 spanners)
- `ipc_catalog_group`, `ipc_subgroup` (text; e.g. `42`/`145`, used to link the IPC diagram)
- `specs` jsonb: `[{label, value, unit, source_ref, verify}]` for job-level figures (e.g. shoe lining min 1.00 mm, drum Ø 164 mm)
- `tools` text[], `consumables` jsonb `[{name, spec, source_ref}]` (e.g. Molykote Paste U)
- `sources` jsonb: `[{ref, kind: 'haynes'|'wis'|'other', citation, note}]`. `ref` is a short id the steps point at (e.g. `H9-13`).
- `status`: `draft` | `checked` (Chris marks it checked after reviewing it against the source)
- `imported_at`, `format_version`

**`procedure_steps`** — ordered steps.
- `procedure_id` (cascade), `step_no` (int), `phase` (text: e.g. "Check first", "Adjust", "Remove", "Refit", "Test")
- `text` (own-words instruction), `caution` (text, shown highlighted), `torque_nm` (numeric), `torque_item` (text)
- `measure_label` (text, optional; makes the runner ask for a value, e.g. "Strokes backed off, left")
- `ipc_part_ids` uuid[] (optional; parts this step fits or replaces) plus `part_numbers` text[] holding every number from the file, resolved or not, so links can be rebuilt after an IPC re-scrape *(builder-check call)*
- `edited_at` (timestamptz, set when Chris edits the step in-app)
- `source_ref` (matches a `procedures.sources[].ref`), `source_detail` (e.g. "§13.7, p 9.11"), `verify` (boolean)
- `branch_note` (text, optional; e.g. "Only if the check above fails")

**`procedure_parts`** — parts the whole job may need.
- `procedure_id`, `ipc_part_id` (FK ipc_parts, set null; may be empty), and always `part_number` + `name` (so a stale or missing IPC link can be re-resolved), `quantity`, `note` (e.g. "renew as routine"), `optional` (boolean)

**`procedure_runs`** — one use of a procedure on the car.
- `procedure_id` (FK, **restrict**: a procedure with runs can't be deleted), `vehicle_id`, `snag_id` (FK snags, set null), `work_order_id` (FK work_orders, set null)
- `status`: `planned` | `in_progress` | `done` | `abandoned`; `started_at`, `finished_at`, `odometer_km`, `outcome_note`

**`procedure_run_steps`** — the ticks.
- `run_id` (cascade), `step_no` (unique per run), `step_text_snapshot`, `phase_snapshot`, `done_at`, `skipped` (bool), `measured_value` (text), `note`, `client_updated_at` (timestamptz, from the phone; used for last-write-wins)
- Snapshots mean a run keeps its own record even if the procedure is re-imported and its steps replaced.

### 6.3 Import format `procedure.v1`

One JSON file per procedure. The Haynes reader and the WIS extractor both write it.

```json
{
  "format": "procedure.v1",
  "vehicle": { "vin": "ADB2020186F450004" },
  "external_key": "haynes:w202:ch9:s13",
  "job_key": "parking-brake-adjust",
  "title": "Parking brake — check and adjust",
  "system": "Brakes",
  "summary": "...",
  "difficulty": "2/5 (Haynes)",
  "ipc": { "catalog_group": "42", "subgroup": "145" },
  "sources": [{ "ref": "H9", "kind": "haynes", "citation": "Haynes W202 C-Class, Ch 9 Braking system", "note": "" }],
  "specs": [{ "label": "Shoe lining minimum", "value": "1.00", "unit": "mm", "source_ref": "H9", "verify": false }],
  "tools": ["Long slim screwdriver", "Axle stands"],
  "consumables": [{ "name": "Molykote Paste U or G-Rapid", "spec": "adjuster threads", "source_ref": "H9" }],
  "parts": [{ "part_number": "A2014200373", "name": "Brake adjuster", "quantity": 2, "optional": true, "note": "only if damaged" }],
  "steps": [
    { "phase": "Check first", "text": "...", "caution": "", "torque_nm": null, "torque_item": null,
      "measure_label": null, "part_numbers": [], "source_ref": "H9", "source_detail": "§13.7, p 9.11",
      "verify": false, "branch_note": null }
  ]
}
```

Rules:
- The vehicle is matched by VIN against `vehicles.vin`; no match = import refused with a clear message.
- Part numbers are resolved to `ipc_parts` rows for that vehicle's catalogue; unresolved numbers are kept as plain `part_number` + `name` and shown as "not in IPC". *(Builder-check call)* When a number matches several IPC rows, prefer the row in the procedure's `ipc` group/subgroup (a part may carry its own `ipc` override); if still ambiguous, take the first and flag it in the preview. "Add to snag" inserts that one link.
- Re-import with the same `external_key` updates the procedure and replaces its steps, specs and parts. Runs are untouched (snapshots). *(Builder-check call)* In-app edits are overwritten: the preview lists every step with `edited_at` set and warns that those edits and the "checked" status will be lost, so Chris can carry the corrections into the source file first. Status resets to `draft`.
- *(Builder-check call)* A run copies **all** steps into `procedure_run_steps` when it starts. An in-progress run carries on with its own copy; if the procedure was re-imported since, the runner shows a banner "This procedure has been updated since this run started".
- *(Builder-check call)* Backup: the five new tables join the in-app and CLI backup. IPC tables stay out (they are re-importable from the CSVs); procedure rows keep `part_number`, so links can be re-resolved after an IPC re-import.
- Validation is a pure function with unit tests (required fields, `source_ref` must exist in `sources`, steps non-empty, numbers numeric). Invalid files show every problem at once and write nothing.
- Preview before writing: title, step count, flagged "verify" count, parts resolved vs not.

### 6.4 Screens

**`/procedures` page (all devices, in the "More" menu on phone).** Lists procedures for the active vehicle grouped by `job_key`, with source badges (Haynes / WIS), status (draft/checked), verify-flag count and how many runs. "Import procedure" button opens a file picker → preview → confirm.

**Procedure detail.** Header (title, sources, IPC diagram link to `/ipc`), specs table, tools, consumables, parts list (with "Add to snag" for linking to a snag's IPC parts), then steps grouped by phase. Steps with `verify` show an amber "verify" chip; cautions are highlighted; torque shows as a pill (`20 Nm`). Light edits: change a step's text, caution, torque or verify flag; mark the whole procedure "checked". No adding or reordering steps (re-import does that).

**Runner (phone-first).** Started from a snag ("Use a procedure" → pick → creates a `procedure_run` linked to the snag and, if the snag has a work order, to it too). One step per card, large tap targets: Done / Skip, optional measured value, optional note. Progress bar, phase headings, branch notes ("only if…"). Each tick is kept offline-safe (§6.5, Chris's decision). Finish asks for an outcome note; finishing does **not** auto-resolve the snag (Chris resolves it himself, as now).

**Snag detail.** New "Procedures" section listing runs for this snag (status, progress) with Continue / View.

### 6.5 Offline-safe ticks (Chris's decision)

Garage signal is unreliable, so ticks must survive a dropped connection, a backgrounded tab and a reload.

- Every tick, skip, measured value or note is written **first to a local queue** in `localStorage` (key per run), then sent to Supabase. The card shows its state: saved ✓, waiting ⏳, or failed ⚠ (with the error).
- A step's write is an **upsert on (`run_id`, `step_no`)** carrying the phone's `client_updated_at`. Sending the same entry twice is harmless; a later entry for the same step replaces an earlier one (last write wins).
- The queue is retried when the browser reports it is back online, when the tab becomes visible again, every 30 seconds while the runner is open, and when the app next starts.
- On opening a run, the runner shows server rows overlaid with any newer queued entries, so nothing the phone still holds disappears from view.
- A banner shows "N ticks waiting to send" until the queue is empty. Finishing a run is allowed offline (it is queued like a tick); the run shows "Done — waiting to send" until it lands.
- The run's step list (its snapshot) is cached with the queue, so an open runner keeps working with no signal.
- `localStorage` access is wrapped in try/catch and feature-detected (private browsing on iPad Safari can refuse it); if it is unavailable the runner falls back to "error and retry" and says so.
- **Limits, stated plainly:** starting a new run needs signal (the run row must be created first). The app has no offline install (service worker), so a full reload with no signal at all can't load the app; the queued ticks stay on the phone and send the next time the app opens with signal. A service worker is out of scope for this release.
- Pure, unit-tested queue logic: `enqueue`, `mergeServerAndQueue`, `drainQueue` (with a fake sender that fails some writes).

### 6.6 First content: parking brake procedure

Built from the saved Haynes read-out (`Manuals/Haynes/Ch09/_readout.md`), written by Claude in own words with paragraph citations, saved as `Manuals/procedures/haynes-w202-ch9-parking-brake.json` (gitignored) and imported through the app like any other file. Structure:
1. **Check first** — the two sides turn opposite ways by design (left bottom→up, right top→down, §13.7); confirm cables move freely; count ratchet clicks to full application (should be under 10).
2. **Adjust** — §13 steps 3–10 with stroke counting and the equal-drag test; wheel bolts 110 Nm.
3. **Only if adjusting still misbehaves: remove and inspect shoes** — §7 rear disc (brake fully released; new disc screw 10 Nm), §16 removal, auto-adjuster preload under the rear seat.
4. **Refit** — knurled ring to the front; lower spring long hook to the upper shoe; grease; reset auto-adjuster; refit disc; then §13 again.
5. **Test** — both wheels drag at the same point; full application under 10 clicks.

Parts from IPC 42/045 and 42/145 (adjuster A2014200373, return springs, disc screw), marked optional.

## 7. What's left to the builder

- Exact component split, file names and CSS, as long as it follows the existing page patterns (`Snags.jsx`, `WorkOrders.jsx`).
- How the import preview looks.
- Index choices and whether `ipc_part_ids` on steps is an array or a join table.
- Wording of empty states and errors.

## 8. Tests before code

Pure, unit-tested logic (Vitest, `--no-file-parallelism` on this machine):
- `validateProcedureFile()` — valid file passes; each rule failure is reported; multiple failures reported together.
- `planImport()` — new vs re-import (same `external_key`), part-number resolution against an IPC list, VIN mismatch refusal.
- Offline queue: `enqueue`, `mergeServerAndQueue`, `drainQueue` — duplicates harmless, newer entry wins, failed sends stay queued, localStorage unavailable handled.
- `runProgress()` — counts done/skipped/total per phase; snapshot steps independent of current steps.
- Backup plan includes the new tables in an FK-safe order (extend `backup.test.js`).

Then: type/lint clean, `vite build`, and a browser click-test of import → detail → runner on a phone-sized viewport with tagged throwaway data, cleaned up afterwards.

## 9. Order after this design

1. Implementation plan (writing-plans), then build in a worktree on E.
2. Write the Haynes parking brake procedure JSON and import it.
3. WIS extractor prompt for the starter and seatbelt buckle (produces `procedure.v1` files).
4. Re-scrape IPC diagram 15/015 (starter motor).
