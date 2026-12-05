// Pure "To buy" list logic. No React/Supabase deps, so it is unit-testable and shared by
// the To buy page, the Work Orders list, the Dashboard job board and the Snags board.
//
// Three sources feed the list, none of them changed by it:
//   job    — work_order_parts still 'Planned' (not fitted, not yet copied to parts) on an
//            Open / In Progress work order
//   due    — maintenance_schedules that are overdue or due soon, unless an open work order
//            already covers them (its parts are then listed under the job instead)
//   snag   — IPC parts linked to an open snag that has no open work order yet
//   wish   — parts rows with status 'Wanted' that are not on an open job: the wish list.
//            They are NOT to buy yet (Chris, Dec 2026: parts to buy are tied to a job), so
//            the page lists them apart and leaves them out of every total.

import { evaluate, byUrgency } from './maintenance'

export const OPEN_JOB = ['Open', 'In Progress']

const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v))

// Line cost in KES: the stored total, else quantity × unit, else null (unpriced).
export function lineCost(row) {
  const total = num(row.total_cost_kes)
  if (total != null && total > 0) return total
  const unit = num(row.unit_cost_kes)
  if (unit == null || unit <= 0) return null
  return unit * (num(row.quantity) ?? 1)
}

// buildToBuy({ workOrders, parts, schedules, odoBy, now })
//  - workOrders: work_orders rows with nested work_order_parts and (optionally)
//    work_order_schedule_items(maintenance_schedule_id)
//  - parts: parts rows (only status 'Wanted' are used)
//  - schedules: maintenance_schedules rows
//  - odoBy: { [vehicle_id]: current odometer }
//  - bought: { due: Set, snag: Set } from boughtFromParts — reminders / snag parts already bought
// Returns items, each { key, source, vehicleId, name, detail, partNumber, brand, qty, cost,
// jobId, jobTitle, scheduleId, status, remKm, remDays }.
export function buildToBuy({ workOrders = [], parts = [], schedules = [], snags = [], odoBy = {}, now, bought } = {}) {
  const boughtDue = bought?.due || new Set()
  const boughtSnag = bought?.snag || new Set()
  const items = []
  const openJobs = workOrders.filter(w => OPEN_JOB.includes(w.status))
  const jobById = Object.fromEntries(openJobs.map(w => [w.id, w]))
  const coveredSchedules = new Set()

  for (const w of openJobs) {
    for (const l of w.work_order_schedule_items || []) coveredSchedules.add(l.maintenance_schedule_id)
    for (const p of w.work_order_parts || []) {
      if (p.status !== 'Planned' || p.parts_id) continue
      items.push({
        key: `job-${p.id}`, source: 'job', vehicleId: w.vehicle_id,
        name: p.part_name, detail: null, partNumber: p.part_number || null, brand: p.brand || null,
        qty: num(p.quantity), cost: lineCost(p),
        jobId: w.id, jobTitle: w.title, openedAt: w.opened_at || null,
      })
    }
  }

  const due = schedules
    .filter(s => s.is_active !== false && !coveredSchedules.has(s.id) && !boughtDue.has(s.id))
    .map(s => ({ s, ...evaluate(s, odoBy[s.vehicle_id], { now }) }))
    .filter(e => e.status === 'overdue' || e.status === 'soon')
    .sort((a, b) => byUrgency({ ...a, priority: a.s.priority }, { ...b, priority: b.s.priority }))
  for (const e of due) {
    items.push({
      key: `due-${e.s.id}`, source: 'due', vehicleId: e.s.vehicle_id,
      name: e.s.item, detail: e.s.parts_needed || null, partNumber: null, brand: null,
      qty: null, cost: null, scheduleId: e.s.id,
      status: e.status, remKm: e.remKm, remDays: e.remDays,
    })
  }

  for (const n of snags) {
    if (!OPEN_JOB.includes(n.status) || (n.work_order_id && jobById[n.work_order_id])) continue
    for (const link of n.snag_ipc_parts || []) {
      if (boughtSnag.has(link.id)) continue
      const ipc = link.ipc_parts || {}
      items.push({
        key: `snag-${link.id}`, source: 'snag', vehicleId: n.vehicle_id,
        name: ipc.name || ipc.part_number || 'IPC part', detail: null, partNumber: ipc.part_number || null, brand: null,
        qty: num(link.quantity_needed), cost: null, snagId: n.id, snagTitle: n.title,
      })
    }
  }

  for (const p of parts) {
    if (p.status !== 'Wanted') continue
    const job = p.work_order_id ? jobById[p.work_order_id] : null
    items.push({
      key: `wanted-${p.id}`, source: job ? 'job' : 'wish', vehicleId: p.vehicle_id,
      name: p.part_name, detail: null, partNumber: p.part_number || p.oem_number || null, brand: p.brand || null,
      qty: num(p.quantity), cost: lineCost(p), partId: p.id,
      jobId: job?.id ?? null, jobTitle: job?.title ?? null, openedAt: job?.opened_at ?? null,
    })
  }
  return items
}

// { count, priced, unpriced, total } for any list of items.
export function summarize(items = []) {
  const priced = items.filter(i => i.cost != null)
  return {
    count: items.length,
    priced: priced.length,
    unpriced: items.length - priced.length,
    total: priced.reduce((s, i) => s + i.cost, 0),
  }
}

// "3 to buy · KES 4,500", "3 to buy · not priced", "3 to buy · KES 4,500 + 1 not priced", or null when empty.
export function formatSummary(sum) {
  if (!sum || !sum.count) return null
  const head = `${sum.count} to buy`
  if (!sum.priced) return `${head} · not priced`
  const money = `KES ${Math.round(sum.total).toLocaleString('en-US')}`
  return sum.unpriced ? `${head} · ${money} + ${sum.unpriced} not priced` : `${head} · ${money}`
}

// Items for one job, for job cards and the work order editor.
export const itemsForJob = (items, jobId) => items.filter(i => i.source === 'job' && i.jobId === jobId)

// Group items into the page's sections, in the order the page shows them:
// jobs (one group per job, oldest job first), then due reminders, then snags without a job,
// then the wish list (not to buy until it is on a job).
export function groupForPage(items = []) {
  const jobs = new Map()
  for (const i of items.filter(x => x.source === 'job')) {
    if (!jobs.has(i.jobId)) jobs.set(i.jobId, { jobId: i.jobId, title: i.jobTitle, vehicleId: i.vehicleId, openedAt: i.openedAt, items: [] })
    jobs.get(i.jobId).items.push(i)
  }
  const jobGroups = [...jobs.values()].sort((a, b) => String(a.openedAt || '').localeCompare(String(b.openedAt || '')))
  return {
    jobs: jobGroups,
    due: items.filter(i => i.source === 'due'),
    snags: [...items.filter(i => i.source === 'snag').reduce((m, i) => {
      if (!m.has(i.snagId)) m.set(i.snagId, { snagId: i.snagId, title: i.snagTitle, vehicleId: i.vehicleId, items: [] })
      m.get(i.snagId).items.push(i)
      return m
    }, new Map()).values()],
    wish: items.filter(i => i.source === 'wish').sort((a, b) => String(a.name).localeCompare(String(b.name))),
  }
}

// Items that are actually to buy: everything except the wish list.
export const toBuyOnly = (items = []) => items.filter(i => i.source !== 'wish')

// Per-vehicle counts for the car filter: { [vehicleId]: count }.
export function countByVehicle(items = []) {
  const out = {}
  for (const i of items) out[i.vehicleId] = (out[i.vehicleId] || 0) + 1
  return out
}

// "N to buy · KES x" for one work order row (with nested work_order_parts), or null when the
// job is closed or has nothing left to buy. Used on job cards.
export function jobToBuySummary(wo) {
  if (!wo) return null
  return formatSummary(summarize(buildToBuy({ workOrders: [wo] })))
}
