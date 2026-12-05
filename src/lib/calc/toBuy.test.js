import { describe, it, expect } from 'vitest'
import { buildToBuy, summarize, formatSummary, groupForPage, itemsForJob, countByVehicle, lineCost, toBuyOnly } from './toBuy'

const NOW = new Date('2026-12-05T08:00:00')
const MERC = 'merc', POLO = 'polo'

const brakeJob = {
  id: 'wo1', vehicle_id: MERC, title: 'Rear brake', status: 'Open', opened_at: '2026-12-04',
  work_order_schedule_items: [],
  work_order_parts: [
    { id: 'p1', part_name: 'Pads', part_number: 'A0024205120', status: 'Planned', quantity: 1, unit_cost_kes: 4500 },
    { id: 'p2', part_name: 'Bolts', status: 'Planned', quantity: 4, unit_cost_kes: null },
    { id: 'p3', part_name: 'Disc', status: 'Fitted', quantity: 2, unit_cost_kes: 6000 },
    { id: 'p4', part_name: 'Copied', status: 'Planned', parts_id: 'x', quantity: 1 },
  ],
}
const closedJob = { id: 'wo2', vehicle_id: MERC, title: 'Old', status: 'Closed', work_order_parts: [{ id: 'q', part_name: 'Q', status: 'Planned' }] }
const plugs = { id: 's1', vehicle_id: MERC, item: 'Spark Plugs', next_due_odometer: 293145, parts_needed: 'NGK BCP6E x4', is_active: true }
const oil = { id: 's2', vehicle_id: MERC, item: 'Oil', next_due_odometer: 296410, is_active: true } // 2,258 km away: ok
const filter = { id: 's3', vehicle_id: MERC, item: 'Air filter', next_due_odometer: 294900, is_active: true } // soon
const off = { id: 's4', vehicle_id: MERC, item: 'Off', next_due_odometer: 1, is_active: false }
const wanted = { id: 'w1', vehicle_id: POLO, part_name: 'Wiper', status: 'Wanted', quantity: 2, unit_cost_kes: 500 }
const owned = { id: 'w2', vehicle_id: POLO, part_name: 'Bulb', status: 'In Stock' }

const build = (extra = {}) => buildToBuy({
  workOrders: [brakeJob, closedJob], parts: [wanted, owned], schedules: [plugs, oil, filter, off],
  odoBy: { [MERC]: 294152 }, now: NOW, ...extra,
})

describe('lineCost', () => {
  it('uses the stored total, else qty × unit, else null', () => {
    expect(lineCost({ total_cost_kes: 900, unit_cost_kes: 1, quantity: 1 })).toBe(900)
    expect(lineCost({ unit_cost_kes: 500, quantity: 2 })).toBe(1000)
    expect(lineCost({ unit_cost_kes: 500 })).toBe(500)
    expect(lineCost({ unit_cost_kes: null, quantity: 2 })).toBeNull()
    expect(lineCost({ total_cost_kes: 0, unit_cost_kes: 0 })).toBeNull()
  })
})

describe('buildToBuy', () => {
  it('takes planned, not-yet-copied parts from open jobs only', () => {
    const jobs = build().filter(i => i.source === 'job')
    expect(jobs.map(i => i.name)).toEqual(['Pads', 'Bolts'])
    expect(jobs[0]).toMatchObject({ jobId: 'wo1', jobTitle: 'Rear brake', cost: 4500, vehicleId: MERC })
    expect(jobs[1].cost).toBeNull()
  })

  it('lists overdue then due-soon reminders, skipping ok and inactive ones', () => {
    const due = build().filter(i => i.source === 'due')
    expect(due.map(i => i.name)).toEqual(['Spark Plugs', 'Air filter'])
    expect(due[0]).toMatchObject({ status: 'overdue', remKm: -1007, detail: 'NGK BCP6E x4' })
    expect(due[1].status).toBe('soon')
  })

  it('leaves out a reminder an open job already covers', () => {
    const job = { ...brakeJob, work_order_schedule_items: [{ maintenance_schedule_id: 's1' }] }
    const due = build({ workOrders: [job] }).filter(i => i.source === 'due')
    expect(due.map(i => i.name)).toEqual(['Air filter'])
  })

  it('takes Wanted parts, and puts one tied to an open job under that job', () => {
    expect(build().filter(i => i.source === 'wish').map(i => i.name)).toEqual(['Wiper'])
    const tied = { ...wanted, id: 'w3', vehicle_id: MERC, work_order_id: 'wo1' }
    const item = build({ parts: [tied] }).find(i => i.partId === 'w3')
    expect(item).toMatchObject({ source: 'job', jobId: 'wo1' })
  })

  it('handles a car with no odometer (date-only reminders still work)', () => {
    const dated = { id: 's5', vehicle_id: POLO, item: 'Licence', next_due_date: '2026-12-01', is_active: true }
    const due = buildToBuy({ schedules: [dated], now: NOW })
    expect(due[0]).toMatchObject({ status: 'overdue', remKm: null })
  })
})

describe('summarize / formatSummary', () => {
  it('counts priced and unpriced lines', () => {
    const s = summarize(build())
    expect(s).toEqual({ count: 5, priced: 2, unpriced: 3, total: 5500 })
    expect(formatSummary(s)).toBe('5 to buy · KES 5,500 + 3 not priced')
  })
  it('words the all-priced, none-priced and empty cases', () => {
    expect(formatSummary({ count: 2, priced: 2, unpriced: 0, total: 1200 })).toBe('2 to buy · KES 1,200')
    expect(formatSummary({ count: 2, priced: 0, unpriced: 2, total: 0 })).toBe('2 to buy · not priced')
    expect(formatSummary(summarize([]))).toBeNull()
  })
})

describe('grouping', () => {
  it('groups jobs, then due, then wish list', () => {
    const g = groupForPage(build())
    expect(g.jobs).toHaveLength(1)
    expect(g.jobs[0]).toMatchObject({ jobId: 'wo1', title: 'Rear brake' })
    expect(g.jobs[0].items).toHaveLength(2)
    expect(g.due).toHaveLength(2)
    expect(g.wish).toHaveLength(1)
  })
  it('picks one job’s items and counts per car', () => {
    const items = build()
    expect(itemsForJob(items, 'wo1')).toHaveLength(2)
    expect(itemsForJob(items, 'nope')).toHaveLength(0)
    expect(countByVehicle(items)).toEqual({ [MERC]: 4, [POLO]: 1 })
  })
})

describe('jobToBuySummary', () => {
  it('summarises one open job and ignores closed or missing ones', async () => {
    const { jobToBuySummary } = await import('./toBuy')
    expect(jobToBuySummary(brakeJob)).toBe('2 to buy · KES 4,500 + 1 not priced')
    expect(jobToBuySummary(closedJob)).toBeNull()
    expect(jobToBuySummary(null)).toBeNull()
  })
})

describe('snag IPC parts', () => {
  const link = (id) => ({ id, quantity_needed: 2, ipc_parts: { part_number: 'A1', name: 'HOSE' } })
  const snag = { id: 'n1', vehicle_id: MERC, title: 'Leak', status: 'Open', work_order_id: null, snag_ipc_parts: [link('l1')] }
  it('lists IPC parts of an open snag with no open job', () => {
    const items = buildToBuy({ snags: [snag] })
    expect(items).toEqual([expect.objectContaining({ source: 'snag', name: 'HOSE', partNumber: 'A1', qty: 2, snagId: 'n1', snagTitle: 'Leak' })])
    expect(groupForPage(items).snags).toEqual([expect.objectContaining({ snagId: 'n1', title: 'Leak', items: [expect.any(Object)] })])
  })
  it('skips fixed snags and snags whose open job already carries the parts', () => {
    expect(buildToBuy({ snags: [{ ...snag, status: 'Resolved' }] })).toHaveLength(0)
    expect(buildToBuy({ workOrders: [brakeJob], snags: [{ ...snag, work_order_id: 'wo1' }] }).filter(i => i.source === 'snag')).toHaveLength(0)
    // a snag whose job was closed shows its parts again
    expect(buildToBuy({ workOrders: [closedJob], snags: [{ ...snag, work_order_id: 'wo2' }] })).toHaveLength(1)
  })
})

describe('wish list', () => {
  it('keeps unjobbed Wanted parts out of what is to buy', () => {
    const items = [{ source: 'job', cost: 100 }, { source: 'wish', cost: 50 }, { source: 'due', cost: null }]
    expect(toBuyOnly(items).map(i => i.source)).toEqual(['job', 'due'])
  })
})
