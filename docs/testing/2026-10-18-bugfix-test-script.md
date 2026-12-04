# Test script — dates, work-order close, silent failures

Branch `fix/dates-wo-close-errors` · nothing committed yet.

**Where to run it:** the **laptop in Chrome**. Tests B and C need Chrome DevTools to fake a
"no internet" failure, and phones don't have DevTools.
- Local: start the dev server (`npm run dev`), then open http://localhost:5173 and log in.
- **Right-place check:** the vehicle bar at the top shows **Mercedes C180** and **VW Polo**.

To open DevTools: press **F12**. To fake no internet: click the **Network** tab, open the
throttling dropdown (it says **No throttling**) and choose **Offline**. Set it back to **No throttling** afterwards.

---

## A. Dates default to your local day

| # | Do this | Expected |
|---|---|---|
| A1 | Press F12 → **⋮** menu (top right of DevTools) → **More tools → Sensors**. Under **Location**, choose **Other…** and set **Timezone ID** to `Pacific/Pago_Pago` if it is before 14:00 in Nairobi, or to `Pacific/Kiritimati` if it is 14:00 or later. Keep DevTools open. | — |
| A2 | Click the **Console** tab, paste `new Date().toLocaleDateString('en-CA')` and press Enter | Shows a date that is **different from today in Nairobi** (one day earlier for Pago Pago, one day later for Kiritimati). Note this date. |
| A3 | Reload the page (F5). Go to **Fuel Log → + Log Fill-up** | **Date** field = the date from A2 |
| A4 | Same check on: **Service Log → + Log Service**, **Parts Log → + Log Part**, **Snags → + Log Snag**, **DTC → + Log Code**, **Work Orders → + New Job** (Opened date) | All show the date from A2 |
| A5 | Open an **existing** fuel log → **Edit** | Date = the saved date, **not** today |
| A6 | Sensors → Location → set back to **No override** and reload | Forms show today's Nairobi date again |

(Before this fix, A3–A4 showed the UTC date. The real-life symptom: entries made between midnight and 03:00 got yesterday's date.)

## B. Errors are now shown, not swallowed

Do each one with DevTools → Network → **Offline** turned on, then turn it back to **No throttling**.
While offline the list may also go **blank**: the page tries to reload the list and that fails too.
This is expected (it was already like this before the fix). The list comes back once you're online and reload.

| # | Do this (while Offline) | Expected |
|---|---|---|
| B1 | **Fuel Log** → **Delete** on a row → **Confirm** | A red message saying *"Could not delete fill-up: …"* appears under the page title. Back online + reload: the row is **still there** |
| B2 | **Maintenance** → **Mark Done** on any item | Red *"Could not mark … done: …"*; the item is unchanged after you go back online and reload |
| B3 | **Snags** → **Fix** on an open snag | Red *"Could not mark snag fixed: …"* |
| B4 | **DTC** → **Cleared** on a code | Red *"Could not mark cleared: …"* |
| B5 | **Fleet** → open a vehicle → **Archive Vehicle** → OK in the browser pop-up | Red *"Could not archive …"*; the vehicle is still listed |
| B6 | Back **online**: repeat B1 on a throwaway entry you add first | The row is deleted and **no** red message appears |

(Before this fix, B1–B5 just did nothing, with no message.)

## C. Closing a work order is safe to retry

**Setup (online):** go to **Work Orders → + New Job**, title `TEST close retry`, labour `1000`, Save.
Click **+ Part**, add `Test filter` with status **Fitted**, unit cost `500`. Link one maintenance item and one open snag.

| # | Do this | Expected |
|---|---|---|
| C1 | Turn on **Offline**, click **Close job →** → **Confirm close** | Red message starting *"Close stopped — …"* and ending *"…press Close job again to finish."* The job is still shown (not blanked) The button is **not** stuck on "Closing…" |
| C2 | Back to **No throttling**, click **Close job →** → **Confirm close** again | Work order shows **Closed** with *"Recorded to the Service Log · labour KES 1,000 + parts KES 500"* |
| C3 | **Service Log** | **Exactly one** `TEST close retry` entry (KES 1,000) |
| C4 | **Parts Log** | **Exactly one** `Test filter` entry |
| C5 | **Maintenance** / **Snags** | The linked item shows today as last done · the snag is **Resolved** |
| C6 | Open any **open** job, change **Workshop**, click **Save Job** | Saves with no red message, and the job keeps its status (before this fix, saving the header of an existing job probably failed or could undo a close) |
| C7 | **Snags** → **→ Job** on an open snag → **Save Job**. Then **← All jobs** → **+ New Job** | The second new job has an **empty** title (not *"Fix: …"*) |

**Routes:** with **Offline** on, **Routes** → **Delete** a saved route → **Confirm** → a red *"Could not delete saved route"* appears under **Saved Routes**.

**Cleanup:** delete the test service log, part and work order (or restore your backup on the Backup page).

> Note: C1 fails on the very first write, so it shows the retry is safe but not a failure *halfway*
> through. The halfway case is covered by the automated tests in `src/lib/calc/workorders.test.js`.
