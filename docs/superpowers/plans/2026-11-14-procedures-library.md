# Procedures Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (Chris's standing default: inline execution plus TWO independent review checkpoints — one after Task 4, one on the finished branch). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-vehicle repair procedures imported from a `procedure.v1` JSON file, with a phone-first step runner whose ticks survive lost signal, linked to snags; first content is the Mercedes parking brake procedure from Haynes Ch 9.

**Architecture:** Five new owner-RLS tables. All logic that can be pure (file validation, import planning, progress, offline tick queue) lives in `src/lib/procedures/*` with Vitest tests; pages are thin and call a small Supabase API module. Import runs client-side like Backup/Restore.

**Tech Stack:** React 19, Vite, React Router 7, Supabase JS, Vitest (jsdom where needed). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-14-procedures-library-design.md`

**Worktree:** `E:\stallion-pit-procedures`, branch `feat/procedures-library` (from main@b74493b). Copy `.env` and `.env.local` from `D:\stallion-pit` into the worktree before running tests (they are gitignored).

## Global Constraints

- No new npm dependencies. C: has ~2 GB free: install nothing.
- Every table: `user_id uuid not null references auth.users(id) default auth.uid()`, RLS enabled, four owner policies (copy the loop in `0017_ipc_catalog.sql`).
- Every Supabase write checks `error` and shows it; list views use a `listError` banner.
- Dates: `localToday()` from `src/lib/dates.js`; never `toISOString().split('T')[0]`.
- Never send GENERATED/trigger columns or `id/created_at/user_id` in update payloads.
- Every async handler: loading flag → try/catch/finally → visible error.
- `localStorage`: always via the safe wrapper (Task 4); never touch it directly.
- Unverified figures show an amber "verify" chip; every step shows its `source_detail`.
- Tests: `npx vitest run --no-file-parallelism <files>` (parallel workers OOM on this machine).
- Commits: Conventional Commits, stage explicit paths only (never `git add -A`), end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never commit anything under `Manuals/`. Nothing is pushed or merged until Chris verifies.
- Migration file name uses a timestamp (`20261114120000_procedures.sql`) to avoid colliding with `0023` on `feat/polo-parts-orders`.

## Review Focus

1. **A tick made offline, then the tab is closed and reopened with signal** → the tick is sent and shows ✓; nothing is lost or duplicated. Pinned in Task 4 (`drainQueue` keeps failed entries; re-drain after reload sends them) and Task 8 click-test.
2. **The same step ticked, unticked, then ticked again while offline** → only the latest state reaches the server. Pinned in Task 4 (`enqueue` keeps one entry per step, newest wins).
3. **Importing a file for the wrong car (VIN of the Polo, or a VIN with lowercase/spaces)** → refused with a clear message; VIN compare is trimmed and case-insensitive. Pinned in Task 3.
4. **Re-importing a procedure after Chris edited a step** → preview names the edited steps and warns; runs untouched. Pinned in Task 3 (`editedSteps`) and Task 6.
5. **A file with several problems (missing title, unknown `source_ref`, non-numeric torque)** → every problem listed at once, nothing written. Pinned in Task 2.

---

### Task 1: Database tables

**Files:**
- Create: `supabase/migrations/20261114120000_procedures.sql`

Tables and columns exactly as spec §6.2, plus:
- `procedures`: unique index `(user_id, external_key)`; `status text not null default 'draft' check (status in ('draft','checked'))`; `format_version text not null default 'procedure.v1'`; `updated_at timestamptz not null default now()`.
- `procedure_steps`: unique `(procedure_id, step_no)`.
- `procedure_parts`: `quantity numeric not null default 1`, `optional boolean not null default false`.
- `procedure_runs`: `procedure_id ... on delete restrict`; `status ... default 'planned' check (status in ('planned','in_progress','done','abandoned'))`; `procedure_updated_at timestamptz` (copy of `procedures.updated_at` when the run started — drives the "updated since" banner).
- `procedure_run_steps`: unique `(run_id, step_no)` (upsert target).
- Indexes on every FK column used in filters (`vehicle_id`, `procedure_id`, `snag_id`, `run_id`).
- Idempotent (`create table if not exists`, `drop policy if exists`).

- [ ] **Step 1: Write the migration.**
- [ ] **Step 2: Hand Chris the apply instructions** (he applies it; the Supabase MCP has no access to this project):
  1. Open https://supabase.com/dashboard/project/mwakgpzcqoalxtvqucki/sql/new
  2. Right-place check: `select make, model, vin from vehicles order by 1;` → must list the Mercedes (VIN `ADB2020186F450004`) and the VW Polo.
  3. Paste the whole of `E:\stallion-pit-procedures\supabase\migrations\20261114120000_procedures.sql`, Run.
  4. Expected: "Success. No rows returned". Then `select count(*) from procedures;` → `0`.
  Also confirm the Mercedes row's `vin` is filled; if empty, Chris sets it in Fleet first (import matches on VIN).
- [ ] **Step 3: Commit** `feat(procedures): add procedures tables with owner RLS`.

### Task 2: File validation

**Files:**
- Create: `src/lib/procedures/format.js`, `src/lib/procedures/format.test.js`

**Interfaces:**
- Produces: `FORMAT = 'procedure.v1'`; `validateProcedureFile(obj: unknown) => string[]` (empty = valid; messages are plain English and name the step number, e.g. `"Step 4: source_ref 'H8' is not listed in sources"`).

Rules: `format === 'procedure.v1'`; non-empty strings `vehicle.vin`, `external_key`, `job_key`, `title`; `sources` non-empty array, each with unique `ref` and `kind` in `haynes|wis|other`; `steps` non-empty; each step has non-empty `phase` and `text`; every `source_ref` (steps, specs, consumables) exists in `sources`; `torque_nm` null or finite number; `parts[].quantity` positive number when present; `verify` boolean when present.

- [ ] **Step 1: Failing tests** — `accepts the sample file` (a minimal valid fixture defined in the test); `rejects wrong format`; `reports missing title and unknown source_ref together` (expect both messages, length ≥ 2); `rejects non-numeric torque on step 3` (message contains `"Step 3"`); `rejects empty steps`; `rejects duplicate source refs`; `rejects null/array/string input with one message`.
- [ ] **Step 2: Run** `npx vitest run --no-file-parallelism src/lib/procedures/format.test.js` → FAIL (module missing).
- [ ] **Step 3: Implement** `validateProcedureFile` collecting all errors (never throw).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(procedures): validate procedure.v1 files`.

### Task 3: Import planning

**Files:**
- Create: `src/lib/procedures/importPlan.js`, `src/lib/procedures/importPlan.test.js`

**Interfaces:**
- Consumes: `validateProcedureFile` (Task 2).
- Produces: `normaliseVin(s) => string` (trim, remove spaces, upper-case);
  `resolvePart(partNumber, ipcParts, preferred: {catalog_group, subgroup}|null) => {ipcPartId: string|null, ambiguous: boolean}` (exact `part_number` match after normalising spaces/case; prefer rows whose `catalog_group`+`subgroup` equal `preferred`; else first match, `ambiguous: true` when >1 candidate remained);
  `planImport({file, vehicles, ipcParts, existingProcedure, existingSteps}) => { ok: false, errors: string[] } | { ok: true, vehicleId, isReimport, procedureRow, stepRows, partRows, warnings: string[], editedSteps: number[], verifyCount, partsResolved, partsUnresolved }`.
  `procedureRow` has every `procedures` column the file sets (no `id`, `user_id`, `created_at`); `stepRows[i]` has `step_no` = index+1, `ipc_part_ids` (resolved ids) and `part_numbers` (all numbers); `partRows` always carry `part_number` + `name`. `editedSteps` = `step_no`s of `existingSteps` with `edited_at` set. When `isReimport`, `procedureRow.status = 'draft'` and warnings include `"Re-import will reset status to draft"` if existing status was `checked`.

- [ ] **Step 1: Failing tests** — `refuses a file whose VIN matches no vehicle` (errors contain `"No vehicle with VIN"`); `matches VIN ignoring case and spaces` (`" adb2020186f450004 "`); `invalid file returns validation errors and no rows`; `resolves A2014200373 preferring group 42/045 over 42/145`; `flags ambiguous when two rows outside the preferred group`; `keeps unresolved numbers with part_number and name`; `marks re-import and lists edited step numbers [2, 5]`; `resets checked to draft with a warning`; `counts verify steps`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(procedures): plan imports with VIN match and IPC part resolution`.

### Task 4: Offline tick queue and progress (highest risk — review checkpoint 1 after this task)

**Files:**
- Create: `src/lib/procedures/tickQueue.js`, `src/lib/procedures/tickQueue.test.js`, `src/lib/procedures/progress.js`, `src/lib/procedures/progress.test.js`

**Interfaces:**
- Produces:
  - `safeStorage(win = globalThis) => { available: boolean, get(key): string|null, set(key, value): boolean, remove(key): void }` — feature-detects `localStorage` with a write/remove probe inside try/catch; every method catches.
  - `queueKey(runId) => 'sp-proc-queue:' + runId`
  - Entry shapes: `{ kind: 'step', step_no, done_at: string|null, skipped: boolean, measured_value: string|null, note: string|null, client_updated_at: string }` and `{ kind: 'finish', status: 'done'|'abandoned', finished_at, outcome_note, client_updated_at }`.
  - `readQueue(storage, runId) => Entry[]` (bad JSON → `[]`).
  - `enqueue(storage, runId, entry) => Entry[]` — one entry per `step_no` (and one `finish`); a newer `client_updated_at` replaces the older; returns the new queue.
  - `drainQueue(storage, runId, send: (entry) => Promise<{error: any}>) => Promise<{ sent: number, failed: Array<{entry, error}>, remaining: Entry[] }>` — sends steps in `step_no` order, `finish` last; removes only entries whose send returned no error and that were not replaced in storage meanwhile (compare `client_updated_at` before removing); a thrown send counts as failed.
  - `mergeServerAndQueue(serverRows, queue) => rows` — server `procedure_run_steps` rows with queued step entries overlaid when the queued `client_updated_at` is newer (or server has none); each row gets `syncState: 'saved'|'waiting'`.
  - `runProgress(rows) => { total, done, skipped, remaining, byPhase: Array<{phase, total, done, skipped}> }` (`done` = `done_at` set and not skipped; phases in first-appearance order).

- [ ] **Step 1: Failing tests (tickQueue)** — `safeStorage reports unavailable when setItem throws` (fake window whose `localStorage.setItem` throws); `enqueue keeps only the newest entry per step` (tick/untick/tick → one entry, last state); `older entry does not replace newer`; `drainQueue sends steps in order then finish`; `drainQueue keeps failed and thrown entries`; `entry replaced during send is not removed`; `readQueue returns [] on corrupt JSON`; `merge overlays newer queued tick and marks waiting`; `merge keeps server row when queue is older`; `duplicate send is harmless` (drain twice with an always-ok sender → second drain sends 0).
- [ ] **Step 2: Failing tests (progress)** — `counts done, skipped, remaining`; `groups by phase in order`; `empty run is all zeros`.
- [ ] **Step 3: Run both** → FAIL.
- [ ] **Step 4: Implement both modules** (in-memory fake storage object in tests; no jsdom needed).
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `feat(procedures): offline tick queue and run progress`.
- [ ] **Step 7: Review checkpoint 1** — dispatch a fresh reviewer (report only, never fix) with the spec, this plan, and `git diff main -- src/lib/procedures`; brief it on project bug classes: lost writes on flaky network, unguarded async handlers, `crypto.randomUUID`/`localStorage` missing on older iOS Safari, UTC-vs-local dates, sending generated columns. Fix confirmed findings before Task 5.

### Task 5: Supabase API module and backup

**Files:**
- Create: `src/lib/procedures/api.js`
- Modify: `src/lib/backup.js` (BACKUP_TABLES, RESTORE_ORDER), `src/lib/backup.test.js`, `scripts/backup.mjs` (TABLES)

**Interfaces:**
- Consumes: `planImport` result (Task 3), entry shapes (Task 4).
- Produces (all return `{ data, error }`, never throw):
  - `listProcedures(vehicleId)` — procedures with step count, `verify` count and run counts.
  - `getProcedure(id)` — procedure + steps (ordered) + parts.
  - `applyImport(plan)` — insert or update the procedure by `external_key`, then delete + insert its steps and parts. If a later write fails, return the error and the message `"Import partly saved — re-import the same file to finish"` (re-import is idempotent).
  - `updateStep(stepId, patch)` — whitelist `text, caution, torque_nm, verify`; sets `edited_at = now()`.
  - `setProcedureStatus(id, status)`.
  - `startRun({ procedure, steps, snagId, workOrderId, vehicleId })` — insert run (`status 'in_progress'`, `started_at`, `procedure_updated_at`), then insert one `procedure_run_steps` row per step with snapshots; returns run id.
  - `getRun(runId)` — run + run steps + procedure title/`updated_at`.
  - `sendQueueEntry(runId, entry)` — step → upsert on `(run_id, step_no)` with the entry's fields; finish → update the run.
  - `addPartToSnag(snagId, ipcPartId, quantity)` — insert into `snag_ipc_parts`; a unique-violation (already linked) returns no error.
  - `listRunsForSnags(snagIds)` — `{snag_id, id, status, procedure title}` plus progress counts.
- Backup: add the five tables to `BACKUP_TABLES`; in `RESTORE_ORDER` put `procedures, procedure_steps, procedure_parts` after `snags`/`work_orders`/`documents`, then `procedure_runs`, `procedure_run_steps` last.

- [ ] **Step 1: Failing test** in `backup.test.js`: `restore order puts each procedure table after its parents` (procedures after vehicles; procedure_runs after procedures, snags, work_orders; procedure_run_steps after procedure_runs) and `delete order is the reverse`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** backup changes + `api.js`. **Step 4: Run** backup tests → PASS; `npx eslint src/lib/procedures` clean.
- [ ] **Step 5: Commit** `feat(procedures): supabase api and include procedures in backup`.

### Task 6: Procedures page (list, import, detail)

**Files:**
- Create: `src/pages/Procedures.jsx`, `src/pages/Procedures.test.jsx`
- Modify: `src/App.jsx` (routes `procedures`, `procedures/run/:runId`), `src/components/Layout.jsx` (NAV_ITEMS: `{ path: '/procedures', label: 'Procedures', short: 'Proc', icon: '📘', desktopOnly: true }` after Work Orders — desktopOnly puts it in the phone "More" menu)

**Interfaces:**
- Consumes: `validateProcedureFile`, `planImport`, `api.*`, `useVehicle()`.
- Produces: exported pure helper `groupByJob(procedures) => Array<{job_key, items}>` (sorted by title of first item).

Behaviour (spec §6.4): list grouped by `job_key` with source badges, status, verify count, runs; "Import procedure" → file input → `JSON.parse` in try/catch → `planImport` → preview panel (title, steps, verify count, parts resolved/not, ambiguous parts, edited-step warning, status-reset warning) → Confirm writes via `applyImport`. Detail view: specs table, tools, consumables, parts (IPC link to `/ipc`), steps by phase with caution highlight, torque pill, `verify` chip, `source_detail` line; inline edit of one step at a time; "Mark checked". Location state `{ startForSnag: { id, title, workOrderId } }` shows a banner "Pick a procedure to use on snag: <title>" and a "Use on this snag" button per procedure → `startRun` → navigate to `/procedures/run/<id>`. In that same snag context, each resolved part in the detail view has "Add to snag" (`addPartToSnag`). (Snags has no detail view, so the spec's "Procedures section on the snag" lives on the snag list row — Task 7.)

- [ ] **Step 1: Failing test** `groupByJob groups Haynes and WIS versions of the same job`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement page + routes + nav.** **Step 4: Run** → PASS; `npx vite build` succeeds.
- [ ] **Step 5: Commit** `feat(procedures): procedures page with import preview and detail`.

### Task 7: Runner and snag link

**Files:**
- Create: `src/pages/ProcedureRun.jsx`
- Modify: `src/pages/Snags.jsx` (list rows: "→ Procedure" button next to "→ Job" navigating to `/procedures` with `startForSnag`; a run chip per snag from `listRunsForSnags`, e.g. `📘 Parking brake 7/18` linking to the run)
- Modify: `src/index.css` (runner styles; tap targets ≥ 48 px, base font ≥ 17 px on the runner)

**Interfaces:**
- Consumes: `api.getRun`, `api.sendQueueEntry`, `safeStorage`, `enqueue`, `readQueue`, `drainQueue`, `mergeServerAndQueue`, `runProgress`.

Behaviour (spec §6.4–6.5): load run; cache run + steps under `sp-proc-run:<runId>` via `safeStorage` and fall back to it when the fetch fails; show rows from `mergeServerAndQueue`; one card per step with Done / Skip / Undo, optional measured value (when `measure_label`), note; each action → `enqueue` then `drainQueue` with `sendQueueEntry`; card state ✓ / ⏳ / ⚠ with error text; banner "N ticks waiting to send"; retry on `online`, on `visibilitychange` to visible, every 30 s while mounted, and on mount; banner "This procedure has been updated since this run started" when `procedure.updated_at > run.procedure_updated_at`; Finish → outcome note → `enqueue` finish entry (shows "Done — waiting to send" until drained). If `safeStorage().available` is false, show "Offline saving unavailable on this browser — ticks need signal" and send directly. Snag is never auto-resolved.

- [ ] **Step 1: Implement runner + Snags changes + styles.**
- [ ] **Step 2: Verify** `npx vitest run --no-file-parallelism` (whole suite, sequential) all green; `npx vite build` clean; `npx eslint src/pages/ProcedureRun.jsx src/pages/Procedures.jsx src/lib/procedures` shows no new errors beyond the known `set-state-in-effect` pattern.
- [ ] **Step 3: Commit** `feat(procedures): offline-safe step runner linked from snags`.

### Task 8: Parking brake content, click-test, review checkpoint 2

**Files:**
- Create (gitignored, not committed): `Manuals/procedures/haynes-w202-ch9-parking-brake.json` in `D:\stallion-pit` (the Manuals folder lives in the main checkout).

- [ ] **Step 1: Write the procedure file** from `D:\stallion-pit\Manuals\Haynes\Ch09\_readout.md` following spec §6.6: `external_key 'haynes:w202:ch9:parking-brake'`, `job_key 'parking-brake-adjust'`, `ipc {42, 145}`, source `H9` = Haynes W202 C-Class Ch 9; own-words steps with `source_detail` (§/page); torques 110 Nm wheel bolts, 10 Nm disc screw, 50 Nm rear caliper, 20 Nm cable-to-hub bolt; specs lining min 1.00 mm, drum Ø 164 ± 0.2 mm, under 10 clicks; `measure_label` on the stroke-count and click-count steps; fallback phases carry `branch_note "Only if adjusting does not fix it"`; parts A2014200373 ×2 and return springs, `optional: true`; no torque marked `verify:false` unless it is on the read-out's confirmed list. Run it through `validateProcedureFile` in a one-off node check → `[]`.
- [ ] **Step 2: Click-test in the Browser pane** (Chris logs himself in at http://localhost:5173 started from the worktree with `NODE_OPTIONS=--use-system-ca npm run dev`; Claude never types the password): import the file → preview counts correct → detail shows chips/torques → from a **throwaway test snag** "ZZ TEST procedures (delete me)" on the Mercedes start a run → tick 3 steps (✓) → simulate lost signal with `javascript_tool`: replace `window.fetch` with a wrapper that rejects any request to the Supabase host → tick 2 more steps → confirm ⏳ on both and "2 ticks waiting to send" → reload the page (this restores the real fetch, as on a phone regaining signal) → confirm both show ✓ within a few seconds and the server rows exist (`getRun`). Phone width: `resize_window` mobile preset. Then delete the test run and test snag; leave the imported procedure for Chris.
- [ ] **Step 3: Review checkpoint 2** — fresh reviewer, report only, given spec + plan + `git diff main`, same bug-class brief as checkpoint 1 plus RLS on all five tables and backup order. Fix confirmed findings; re-run suite + build.
- [ ] **Step 4: Manual test script for Chris** — `docs/testing/2026-11-14-procedures-manual-test.md`: numbered steps with expected results for import, detail, edit + re-import warning, run from the real parking-brake snag on his phone, airplane-mode tick test.
- [ ] **Step 5: Commit** `docs(testing): manual test script for procedures library`. Stop: hand over to Chris; no merge or push until he has verified.
