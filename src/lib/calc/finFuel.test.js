import { describe, it, expect } from 'vitest'
import { priceOn, splitPayments, pendingFills, foldPending, sumPending, photoReminder } from './finFuel'
import { economyTotals } from './consumption'

const prices = [
  { effective_from: '2026-11-15', price_per_litre_kes: 226.96 },
  { effective_from: '2026-12-15', price_per_litre_kes: 223.96 },
  { effective_from: '2026-10-15', price_per_litre_kes: 226.96 },
]

describe('priceOn', () => {
  it('uses the cycle in force on the day (changes on the 15th)', () => {
    expect(priceOn(prices, '2026-12-14').price_per_litre_kes).toBe(226.96)
    expect(priceOn(prices, '2026-12-15').price_per_litre_kes).toBe(223.96)
  })
  it('returns null before the first known price', () => {
    expect(priceOn(prices, '2026-01-01')).toBeNull()
  })
})

describe('splitPayments', () => {
  const car = { id: 'm', fin_fuel_from: '2026-12-03' }
  const pays = [
    { transaction_id: 'a', vehicle_id: 'm', paid_on: '2026-12-08', amount_kes: 2000 },
    { transaction_id: 'b', vehicle_id: 'm', paid_on: '2026-07-03', amount_kes: 7532 },
    { transaction_id: 'c', vehicle_id: 'p', paid_on: '2026-12-09', amount_kes: 1500 },
  ]
  it('counts payments from the start day and lists older ones for checking', () => {
    const { waiting, older } = splitPayments(pays, car)
    expect(waiting.map(p => p.transaction_id)).toEqual(['a'])
    expect(older.map(p => p.transaction_id)).toEqual(['b'])
  })
  it('keeps payments marked not fuel apart from both lists', () => {
    const { waiting, older, notFuel } = splitPayments([...pays, { transaction_id: 'd', vehicle_id: 'm', paid_on: '2026-12-09', amount_kes: 9130, not_fuel: true }], car)
    expect(waiting.map(p => p.transaction_id)).toEqual(['a'])
    expect(older.map(p => p.transaction_id)).toEqual(['b'])
    expect(notFuel.map(p => p.transaction_id)).toEqual(['d'])
  })
  it('counts nothing when the car has no start day', () => {
    expect(splitPayments(pays, { id: 'm' }).waiting).toEqual([])
  })
})

describe('pendingFills', () => {
  it('estimates litres from the published price', () => {
    const [row] = pendingFills([{ transaction_id: 'a', vehicle_id: 'm', paid_on: '2026-12-08', amount_kes: '2000.00', payee: 'SHELL' }], prices)
    expect(row.volume_litres).toBeCloseTo(8.812, 3)
    expect(row.litres_known).toBe(true)
    expect(row.station).toBe('SHELL')
    expect(row.pending).toBe(true)
  })
  it('keeps the money but no litres when no price is known', () => {
    const [row] = pendingFills([{ transaction_id: 'a', vehicle_id: 'm', paid_on: '2026-01-08', amount_kes: 2000 }], prices)
    expect(row.volume_litres).toBe(0)
    expect(row.litres_known).toBe(false)
    expect(row.total_cost_kes).toBe(2000)
  })
})

describe('foldPending', () => {
  const logs = [ // newest first
    { id: '3', logged_at: '2026-12-20', odometer_km: 1300, volume_litres: 10, total_cost_kes: 2000 },
    { id: '2', logged_at: '2026-12-10', odometer_km: 1100, volume_litres: 10, total_cost_kes: 2000 },
    { id: '1', logged_at: '2026-12-01', odometer_km: 1000, volume_litres: 10, total_cost_kes: 2000 },
  ]
  it('adds a payment to the next logged fill and leaves later ones unplaced', () => {
    const p = [
      { id: 'fin:x', logged_at: '2026-12-12', volume_litres: 5, total_cost_kes: 1000 },
      { id: 'fin:y', logged_at: '2026-12-21', volume_litres: 5, total_cost_kes: 1000 },
    ]
    const { logs: out, unplaced } = foldPending(logs, p)
    expect(out[0].volume_litres).toBe(15)
    expect(out[0].total_cost_kes).toBe(3000)
    expect(out[1].volume_litres).toBe(10)
    expect(unplaced.map(u => u.id)).toEqual(['fin:y'])
    expect(logs[0].volume_litres).toBe(10) // input untouched
  })
  it('makes the window count the extra fuel and money over the same distance', () => {
    const before = economyTotals(logs, 10)
    const { logs: out } = foldPending(logs, [{ id: 'fin:x', logged_at: '2026-12-05', volume_litres: 5, total_cost_kes: 1000 }])
    const after = economyTotals(out, 10)
    expect(after.distance).toBe(before.distance)
    expect(after.volume).toBe(before.volume + 5)
    expect(after.cost).toBe(before.cost + 1000)
  })
})

describe('sumPending', () => {
  it('totals money and litres', () => {
    expect(sumPending([{ total_cost_kes: 2000, volume_litres: 8.8 }, { total_cost_kes: 1000, volume_litres: 4.4 }]))
      .toEqual({ count: 2, kes: 3000, litres: expect.closeTo(13.2, 5) })
  })
})

describe('photoReminder', () => {
  it('is null when nothing waits', () => {
    expect(photoReminder([], [])).toBeNull()
    expect(photoReminder([], [{ status: 'matched', fuel_log_id: 'x' }])).toBeNull()
  })
  it('counts payments missing a photo with the oldest day', () => {
    const r = photoReminder([{ paid_on: '2026-11-21' }, { paid_on: '2026-11-14' }], [])
    expect(r.missing).toBe(2)
    expect(r.oldest).toBe('2026-11-14')
    expect(r.text).toBe('2 Fin payments missing a photo (oldest 2026-11-14)')
  })
  it('counts unlogged photos to check or waiting for a payment', () => {
    const r = photoReminder([], [
      { status: 'check', fuel_log_id: null },
      { status: 'waiting_payment', fuel_log_id: null },
      { status: 'check', fuel_log_id: 'done' },
    ])
    expect(r.text).toBe('1 photo to check · 1 photo waiting for a payment')
  })
})
