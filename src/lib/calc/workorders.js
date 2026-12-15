// Pure logic for closing a work order. No React/Supabase deps, so it is unit-testable.
// Returns the exact set of writes the page should execute (in order) to close a WO without
// double-counting spend: ONE labour-only service_logs row, one parts row per fitted line,
// schedule-item completions, and snag resolutions.

import { computeNextDue } from './maintenance'

const RESOLVED_SNAG = new Set(['Resolved', "Won't Fix"])

// buildClosePlan(wo, woParts, scheduleItems, snags, currentOdo, today)
//  - wo: the work_orders row being closed
//  - woParts: this WO's work_order_parts rows
//  - scheduleItems: the maintenance_schedules rows this WO services
//  - snags: the snags linked to this WO
//  - currentOdo: vehicle's current odometer (fallback when wo.odometer_km is blank)
//  - today: 'YYYY-MM-DD' used when wo.completed_at is blank
// Throws if the WO is already Closed/Cancelled.
//
// Safe to re-run after a close that failed part-way: if wo.service_log_id is already set that
// service log is reused (serviceLogId = its id; the page UPDATES it with serviceLog so header
// edits made between attempts still land), and fitted parts whose work_order_parts row already
// has a parts_id are not copied again (see also matchExistingPart).
export function buildClosePlan(wo, woParts = [], scheduleItems = [], snags = [], currentOdo = null, today = null, completion = null) {
  if (wo.status === 'Closed' || wo.status === 'Cancelled') {
    throw new Error(`Work order is already ${wo.status}`)
  }
  const completedAt = completion ? completion.date : (wo.completed_at || today)
  const odo = completion
    ? (String(completion.odometer ?? '').trim() ? Number(completion.odometer) : null)
    : (wo.odometer_km ?? currentOdo ?? null)
  if (completion) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(completedAt || '') && new Date(completedAt + 'T00:00:00Z')
    if (!date || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== completedAt || (today && completedAt > today))
      throw new Error('Enter the actual completion date (no future date).')
    if ((odo != null && (!Number.isSafeInteger(odo) || odo < 0)) ||
      (odo == null && scheduleItems.some(item => Number(item.distance_interval_km) > 0)))
      throw new Error('Enter the actual odometer in whole kilometres for distance-based schedule items.')
  }

  // 1. labour-only service record (parts spend comes from the parts table → no double-count)
  const serviceLogId = wo.service_log_id ?? null
  const serviceLog = {
    vehicle_id: wo.vehicle_id,
    serviced_at: completedAt,
    odometer_km: odo,
    category: wo.category || 'Work Order',
    description: wo.title,
    workshop: wo.workshop ?? null,
    labour_cost_kes: wo.labour_cost_kes ?? null,
    total_cost_kes: wo.labour_cost_kes ?? 0,
    work_order_id: wo.id,
  }

  // 2. one parts row per FITTED line item (carries _woPartId so the page can link parts_id back)
  const partsRows = (woParts || [])
    .filter(p => p.status === 'Fitted' && !p.parts_id)
    .map(p => ({
      vehicle_id: wo.vehicle_id,
      purchased_at: completedAt,
      part_name: p.part_name,
      part_number: p.part_number ?? null,
      ipc_part_id: p.ipc_part_id ?? null,
      brand: p.brand ?? null,
      quantity: p.quantity ?? 1,
      unit_cost_kes: p.unit_cost_kes ?? null,
      total_cost_kes: p.total_cost_kes ?? null,
      odometer_km: odo,
      status: 'Fitted',
      work_order_id: wo.id,
      _woPartId: p.id,
    }))

  // 2b. fitted lines already bought from the To buy page (parts_id set before close): their
  //     Purchased parts row becomes Fitted, so the Parts log shows it on the car
  const fitLinked = (woParts || [])
    .filter(p => p.status === 'Fitted' && p.parts_id)
    .map(p => ({ id: p.parts_id, patch: { status: 'Fitted', odometer_km: odo } }))

  // 3. complete each linked schedule item (set last-done, recompute next-due)
  const scheduleUpdates = (scheduleItems || []).filter(si => {
    if (!completion) return true
    if (si.last_done_date && completedAt < si.last_done_date) return false
    return !(si.last_done_odometer != null && odo != null && odo < Number(si.last_done_odometer))
  }).map(si => {
    const recomputed = computeNextDue({
      ...si,
      last_done_odometer: odo,
      last_done_date: completedAt,
      next_due_odometer: null,
      next_due_date: null,
    })
    return {
      id: si.id,
      patch: {
        last_done_odometer: odo,
        last_done_date: completedAt,
        next_due_odometer: recomputed.next_due_odometer,
        next_due_date: recomputed.next_due_date,
      },
    }
  })

  // 4. resolve each linked snag that isn't already closed out
  const snagUpdates = (snags || [])
    .filter(s => !RESOLVED_SNAG.has(s.status))
    .map(s => ({ id: s.id, patch: { status: 'Resolved', resolved_at: completedAt } }))

  // 5. the work order itself
  const woUpdate = {
    id: wo.id,
    patch: { status: 'Closed', completed_at: completedAt, closed_by: wo.closed_by ?? null, ...(completion ? { odometer_km: odo } : {}) },
  }

  return { serviceLog, serviceLogId, partsRows, fitLinked, scheduleUpdates, snagUpdates, woUpdate, completedAt }
}

// A fitted part can reach the parts table and then fail to be linked back (parts_id never set).
// On a retry, find that orphan instead of inserting a second copy: same work order, same
// name/number/quantity, and not already claimed by another work-order line.
// Returns the matching parts.id or null.
export function matchExistingPart(row, existingParts = [], claimedIds = new Set()) {
  const hit = existingParts.find(ep =>
    !claimedIds.has(ep.id) &&
    ep.work_order_id === row.work_order_id &&
    ep.part_name === row.part_name &&
    (ep.part_number ?? null) === (row.part_number ?? null) &&
    Number(ep.quantity ?? 1) === Number(row.quantity ?? 1))
  return hit ? hit.id : null
}
