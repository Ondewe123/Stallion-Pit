# Procedures library — manual test script (Chris)

Branch `feat/procedures-library` · Spec `docs/superpowers/specs/2026-11-14-procedures-library-design.md`

**Before you start**
- The 5 new tables must be live (migration `supabase/migrations/20261114120000_procedures.sql`).
- The Mercedes must have VIN `ADB2020186F450004` on the Fleet page.
- Procedure file: `D:\stallion-pit\Manuals\procedures\haynes-w202-ch9-parking-brake.json` (private, not in git). Copy it to your phone if you import from there.

| # | Do this | You should see |
|---|---|---|
| 1 | Select the Mercedes. Open **More → Procedures** (phone) or **Procedures** in the sidebar (laptop). | "No procedures yet…" (or the parking brake procedure if Claude's test already imported it). |
| 2 | Tap **Import procedure**, pick the parking brake JSON. | Preview: 30 steps, 5 marked "verify", parts "8 linked to IPC" (or a few "not in IPC"), source Haynes. |
| 3 | Tap **Import** (or **Replace procedure**). | The procedure opens: Specifications table, Tools, Consumables (Molykote), Parts, then steps grouped Check first → Adjust → Remove and inspect → Refit → Test. Torque pills like "110 Nm · Roadwheel bolts". Amber "verify" chips on 5 items. |
| 4 | On any step tap **Edit**, change a word, **Save step**. | Step shows the new text and an "edited" chip. |
| 5 | Import the same file again. | Preview warns "Re-import will overwrite your edits to step(s) N". Cancel or confirm — your choice. |
| 6 | Go to **Snags**. On your real parking brake snag tap **→ Procedure**. | Procedures page with banner "Pick a procedure to use on snag: …". |
| 7 | Tap **Use on this snag** (once). | Runner opens: title, snag name, progress bar "0 done · 0 skipped · 30 to go", step 1 highlighted. |
| 8 | Tap **Done** on step 1 and 2. Type a number in step 2's "Clicks to full application" first. | Each card turns green with "✓ saved" within a few seconds. |
| 9 | **Airplane-mode test:** turn on airplane mode. Tap **Done** on steps 3 and 4. | Cards show "⏳ waiting to send"; banner "⏳ 2 changes waiting to send". Nothing is lost. |
| 10 | Still in airplane mode, switch to another app and back, or go to Snags. | Snags chip shows "📘 … 2/30 · ⏳ 2 on this phone". |
| 11 | Turn airplane mode off. Open the app or the runner. | Within a few seconds both steps show "✓ saved" and the banner disappears. Chip shows 4/30. |
| 12 | Tap **Finish…**, type an outcome, **Finish run**. | "Finished …" with your note. The snag is NOT closed — resolve it on Snags yourself. |
| 13 | Laptop: **Backup → Download**. | The file includes procedures, procedure_steps, procedure_parts, procedure_runs, procedure_run_steps. |

**Known limits (by design):** starting a run needs signal; the app cannot open from scratch with zero signal (no offline install).
