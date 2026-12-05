import { describe, it, expect } from 'vitest'
import { buyTag, buyDefaults, buildBuyWrites, boughtFromParts } from './buyPart'
import { buildToBuy } from './toBuy'

const SCH = '11111111-1111-1111-1111-111111111111'
const LINK = '22222222-2222-2222-2222-222222222222'
const wanted = { key: 'wanted-p1', source: 'wanted', vehicleId: 'v1', name: 'Wiper', partId: 'p1', qty: 2, cost: 1000 }
const job = { key: 'job-w1', source: 'job', vehicleId: 'v1', name: 'Pads', partNumber: 'A1', brand: 'ATE', jobId: 'j1', qty: 1, cost: null }
const due = { key: `due-${SCH}`, source: 'due', vehicleId: 'v1', name: 'Spark Plugs', scheduleId: SCH, detail: 'Spark plug x4, NON-RESISTOR: NGK BCP6E. Alternatives...' }
const snag = { key: `snag-${LINK}`, source: 'snag', vehicleId: 'v1', name: 'Hose', partNumber: 'H1', snagId: 's1', qty: 1, cost: null }

describe('buyTag / buyDefaults', () => {
  it('tags only reminders and snag parts', () => {
    expect(buyTag(due)).toBe(`[to-buy:due:${SCH}]`)
    expect(buyTag(snag)).toBe(`[to-buy:snag:${LINK}]`)
    expect(buyTag(wanted)).toBeNull()
    expect(buyTag(job)).toBeNull()
  })
  it('prefills unit price from the line cost and a reminder name from its parts text', () => {
    expect(buyDefaults(wanted)).toMatchObject({ qty: 2, unitKes: 500 })
    expect(buyDefaults(due)).toMatchObject({ name: 'Spark plug x4, NON-RESISTOR: NGK BCP6E', qty: 4, unitKes: null })
  })
})

describe('buildBuyWrites', () => {
  const form = { qty: '4', unitKes: '750', shop: ' Kirinyaga Rd ', date: '2026-12-05' }
  it('turns a Wanted row into Purchased in place', () => {
    const w = buildBuyWrites(wanted, form)
    expect(w.insertPart).toBeUndefined()
    expect(w.updatePart).toEqual({ id: 'p1', patch: { quantity: 4, unit_cost_kes: 750, total_cost_kes: 3000, status: 'Purchased', purchased_at: '2026-12-05', supplier: 'Kirinyaga Rd' } })
  })
  it('adds a Purchased row for a job line and prices the line', () => {
    const w = buildBuyWrites(job, { qty: 1, unitKes: 2500, shop: '' }, '2026-12-06')
    expect(w.insertPart).toMatchObject({ part_name: 'Pads', part_number: 'A1', brand: 'ATE', status: 'Purchased', work_order_id: 'j1', purchased_at: '2026-12-06', total_cost_kes: 2500, supplier: null, notes: null })
    expect(w.updateWoPart).toEqual({ id: 'w1', patch: { quantity: 1, unit_cost_kes: 2500, total_cost_kes: 2500 } })
  })
  it('tags a reminder purchase and uses the typed name', () => {
    const w = buildBuyWrites(due, { ...form, name: 'NGK BCP6E' })
    expect(w.insertPart).toMatchObject({ part_name: 'NGK BCP6E', notes: `[to-buy:due:${SCH}]`, work_order_id: null, total_cost_kes: 3000 })
  })
  it('allows a blank price but not a bad quantity', () => {
    expect(buildBuyWrites(snag, { qty: 1, unitKes: '' }, '2026-12-05').insertPart).toMatchObject({ unit_cost_kes: null, total_cost_kes: null, notes: `[to-buy:snag:${LINK}]` })
    expect(() => buildBuyWrites(snag, { qty: 0 })).toThrow(/how many/)
  })
})

describe('boughtFromParts', () => {
  const schedules = [{ id: SCH, last_done_date: '2026-01-29' }]
  it('finds tagged purchases, ignoring Wanted rows and buys before the last service', () => {
    const b = boughtFromParts([
      { status: 'Purchased', purchased_at: '2026-12-05', notes: `[to-buy:due:${SCH}]` },
      { status: 'In Stock', purchased_at: '2026-12-05', notes: `x [to-buy:snag:${LINK}]` },
      { status: 'Wanted', purchased_at: '2026-12-05', notes: '[to-buy:snag:33333333-3333-3333-3333-333333333333]' },
    ], schedules)
    expect([...b.due]).toEqual([SCH])
    expect([...b.snag]).toEqual([LINK])
    expect(boughtFromParts([{ status: 'Purchased', purchased_at: '2025-12-01', notes: `[to-buy:due:${SCH}]` }], schedules).due.size).toBe(0)
  })
  it('drops bought reminders and snag parts from the To buy list', () => {
    const now = new Date('2026-12-05')
    const sch = { id: SCH, vehicle_id: 'v1', item: 'Spark Plugs', next_due_odometer: 293145, last_done_odometer: 273145, last_done_date: '2026-01-29' }
    const snags = [{ id: 's1', vehicle_id: 'v1', title: 'Leak', status: 'Open', snag_ipc_parts: [{ id: LINK, quantity_needed: 1, ipc_parts: { name: 'Hose' } }] }]
    const args = { schedules: [sch], snags, odoBy: { v1: 294152 }, now }
    expect(buildToBuy(args).map(i => i.source)).toEqual(['due', 'snag'])
    const bought = { due: new Set([SCH]), snag: new Set([LINK]) }
    expect(buildToBuy({ ...args, bought })).toEqual([])
  })
})
