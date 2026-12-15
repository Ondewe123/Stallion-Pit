import { describe, it, expect } from 'vitest'
import { buildClosePlan, matchExistingPart } from './workorders'

const baseWO = {
  id: 'wo-1', vehicle_id: 'veh-1', title: 'Major service', status: 'In Progress',
  completed_at: '2026-06-18', odometer_km: 282000, category: 'Major Service',
  workshop: 'Home garage', labour_cost_kes: 4000, closed_by: 'Chris',
}

describe('buildClosePlan', () => {
  it('writes a single LABOUR-ONLY service log (no parts in the total)', () => {
    const parts = [{ id: 'p1', part_name: 'Oil filter', status: 'Fitted', quantity: 1, total_cost_kes: 1500 }]
    const plan = buildClosePlan(baseWO, parts, [], [], null)
    expect(plan.serviceLog.total_cost_kes).toBe(4000)        // labour only
    expect(plan.serviceLog.labour_cost_kes).toBe(4000)
    expect(plan.serviceLog.work_order_id).toBe('wo-1')
    expect(plan.serviceLog.description).toBe('Major service')
  })

  it('creates a parts row per FITTED line only, carrying provenance', () => {
    const parts = [
      { id: 'p1', part_name: 'Oil filter', status: 'Fitted', quantity: 1, unit_cost_kes: 1500, total_cost_kes: 1500 },
      { id: 'p2', part_name: 'Air filter', status: 'Planned', quantity: 1, total_cost_kes: 900 },
    ]
    const plan = buildClosePlan(baseWO, parts, [], [], null)
    expect(plan.partsRows).toHaveLength(1)
    expect(plan.partsRows[0]).toMatchObject({ part_name: 'Oil filter', status: 'Fitted', work_order_id: 'wo-1', _woPartId: 'p1', odometer_km: 282000 })
  })

  it('preserves IPC provenance on fitted parts', () => {
    const parts = [
      { id: 'p1', ipc_part_id: 'ipc-1', part_name: 'Engine mounting', status: 'Fitted', quantity: 1 },
    ]
    const plan = buildClosePlan(baseWO, parts, [], [], null)
    expect(plan.partsRows[0].ipc_part_id).toBe('ipc-1')
  })

  it('completes linked schedule items: sets last-done and recomputes next-due from interval', () => {
    const sched = [{ id: 's1', item: 'Engine Oil', distance_interval_km: 10000, time_interval_months: 12 }]
    const plan = buildClosePlan(baseWO, [], sched, [], null)
    expect(plan.scheduleUpdates).toHaveLength(1)
    expect(plan.scheduleUpdates[0].patch.last_done_odometer).toBe(282000)
    expect(plan.scheduleUpdates[0].patch.last_done_date).toBe('2026-06-18')
    expect(plan.scheduleUpdates[0].patch.next_due_odometer).toBe(292000) // 282000 + 10000
    expect(plan.scheduleUpdates[0].patch.next_due_date).toBe('2027-06-18') // +12 months
  })

  it('resolves linked snags that are not already closed out', () => {
    const snags = [
      { id: 'n1', status: 'Open' },
      { id: 'n2', status: 'In Progress' },
      { id: 'n3', status: 'Resolved' },
      { id: 'n4', status: "Won't Fix" },
    ]
    const plan = buildClosePlan(baseWO, [], [], snags, null)
    expect(plan.snagUpdates.map(u => u.id)).toEqual(['n1', 'n2'])
    expect(plan.snagUpdates[0].patch).toEqual({ status: 'Resolved', resolved_at: '2026-06-18' })
  })

  it('marks the work order Closed with completed date + closed_by', () => {
    const plan = buildClosePlan(baseWO, [], [], [], null)
    expect(plan.woUpdate.patch).toEqual({ status: 'Closed', completed_at: '2026-06-18', closed_by: 'Chris' })
  })

  it('falls back to currentOdo and today when WO lacks them', () => {
    const wo = { ...baseWO, odometer_km: null, completed_at: null }
    const plan = buildClosePlan(wo, [], [{ id: 's1', distance_interval_km: 5000 }], [], 100000, '2026-07-01')
    expect(plan.serviceLog.odometer_km).toBe(100000)
    expect(plan.serviceLog.serviced_at).toBe('2026-07-01')
    expect(plan.scheduleUpdates[0].patch.next_due_odometer).toBe(105000)
    expect(plan.completedAt).toBe('2026-07-01')
  })

  it('defaults labour to 0 in the service log when blank', () => {
    const wo = { ...baseWO, labour_cost_kes: null }
    expect(buildClosePlan(wo, [], [], [], null).serviceLog.total_cost_kes).toBe(0)
  })

  it('throws if the work order is already Closed or Cancelled', () => {
    expect(() => buildClosePlan({ ...baseWO, status: 'Closed' }, [], [], [], null)).toThrow(/already Closed/)
    expect(() => buildClosePlan({ ...baseWO, status: 'Cancelled' }, [], [], [], null)).toThrow(/already Cancelled/)
  })

  it('handles a WO with no parts, schedule items or snags', () => {
    const plan = buildClosePlan(baseWO, [], [], [], null)
    expect(plan.partsRows).toEqual([])
    expect(plan.scheduleUpdates).toEqual([])
    expect(plan.snagUpdates).toEqual([])
    expect(plan.serviceLog).toBeTruthy()
  })
})

describe('buildClosePlan — re-running after a failed close', () => {
  it('reuses an already-recorded service log, still carrying the current header values', () => {
    const plan = buildClosePlan({ ...baseWO, service_log_id: 'sl-1', labour_cost_kes: 5000 }, [], [], [], null)
    expect(plan.serviceLogId).toBe('sl-1')
    expect(plan.serviceLog.total_cost_kes).toBe(5000)
  })

  it('writes the service log when none exists yet', () => {
    const plan = buildClosePlan(baseWO, [], [], [], null)
    expect(plan.serviceLog).not.toBeNull()
    expect(plan.serviceLogId).toBeNull()
  })

  it('skips fitted parts already copied to the parts table on an earlier attempt', () => {
    const parts = [
      { id: 'p1', part_name: 'Oil filter', status: 'Fitted', parts_id: 'part-9' },
      { id: 'p2', part_name: 'Air filter', status: 'Fitted', parts_id: null },
    ]
    const plan = buildClosePlan(baseWO, parts, [], [], null)
    expect(plan.partsRows.map(r => r._woPartId)).toEqual(['p2'])
  })

  it('marks parts bought earlier from To buy as Fitted, and leaves unfitted ones alone', () => {
    const parts = [
      { id: 'p1', part_name: 'Pads', status: 'Fitted', parts_id: 'bought-1' },
      { id: 'p2', part_name: 'Disc', status: 'Planned', parts_id: 'bought-2' },
    ]
    const plan = buildClosePlan({ ...baseWO, odometer_km: 295000 }, parts, [], [], null)
    expect(plan.partsRows).toEqual([])
    expect(plan.fitLinked).toEqual([{ id: 'bought-1', patch: { status: 'Fitted', odometer_km: 295000 } }])
  })
})

describe('matchExistingPart', () => {
  const row = { work_order_id: 'wo-1', part_name: 'Oil filter', part_number: 'OF-1', quantity: 1 }
  it('finds an orphan copy from an earlier attempt', () => {
    const existing = [{ id: 'x', work_order_id: 'wo-1', part_name: 'Oil filter', part_number: 'OF-1', quantity: 1 }]
    expect(matchExistingPart(row, existing)).toBe('x')
  })
  it('ignores parts already claimed by another work-order line', () => {
    const existing = [{ id: 'x', work_order_id: 'wo-1', part_name: 'Oil filter', part_number: 'OF-1', quantity: 1 }]
    expect(matchExistingPart(row, existing, new Set(['x']))).toBeNull()
  })
  it('does not match a different quantity or work order', () => {
    expect(matchExistingPart(row, [{ id: 'a', work_order_id: 'wo-1', part_name: 'Oil filter', part_number: 'OF-1', quantity: 2 }])).toBeNull()
    expect(matchExistingPart(row, [{ id: 'b', work_order_id: 'wo-2', part_name: 'Oil filter', part_number: 'OF-1', quantity: 1 }])).toBeNull()
  })
})

it('records a linked maintenance job at its entered date and odometer, not the vehicle dashboard reading', () => {
  const job = { id: 'wo', vehicle_id: 'car', status: 'Open' }
  const schedule = { id: 'spark', distance_interval_km: 30000, time_interval_months: 24, last_done_date: '2025-03-01' }
  const result = buildClosePlan(job, [], [schedule], [], 299000, '2026-12-15', { date: '2026-10-12', odometer: '291500' })
  expect(result.serviceLog).toMatchObject({ serviced_at: '2026-10-12', odometer_km: 291500, work_order_id: 'wo' })
  expect(result.scheduleUpdates).toEqual([{ id: 'spark', patch: { last_done_date: '2026-10-12', last_done_odometer: 291500, next_due_date: '2028-10-12', next_due_odometer: 321500 } }])
})

it('does not invent mileage or roll back a newer interval when a historical job is closed', () => {
  const job = { id: 'wo', vehicle_id: 'car', status: 'Open' }
  const older = { date: '2026-08-01', odometer: '' }
  expect(() => buildClosePlan(job, [], [{ id: 'spark', distance_interval_km: 10 }], [], 299000, '2026-12-15', older)).toThrow(/odometer/i)
  const result = buildClosePlan(job, [], [{ id: 'fluid', time_interval_months: 24, last_done_date: '2026-10-12' }], [], 299000, '2026-12-15', older)
  expect(result.serviceLog.odometer_km).toBeNull()
  expect(result.scheduleUpdates).toEqual([])
})
