// Fuel payments from the finance app (Fin) that no fill in the Fuel log accounts for yet.
// Pure — no React/Supabase deps. The database links hand-typed fills to their payments
// (public.fin_fuel_payments); this module decides what an unlinked payment means here.
import { num } from './consumption'

const round3 = (n) => Math.round(n * 1000) / 1000

// Published pump price in force on a 'YYYY-MM-DD' date: the newest row whose
// effective_from is on or before it. null when the table has no earlier row.
export function priceOn(prices, dateISO) {
  if (!dateISO) return null
  let best = null
  for (const p of prices || []) {
    const from = String(p.effective_from || '').slice(0, 10)
    if (!from || from > dateISO) continue
    if (!best || from > best.effective_from) best = { ...p, effective_from: from }
  }
  return best
}

// Payments on or after the car's start day are fills waiting for their photo (counted);
// older ones are only listed for checking (not counted), because before that day the
// hand-typed log was the record and an unmatched payment may not have been fuel.
// Payments marked "not fuel" are kept apart (never counted) so they can be undone.
export function splitPayments(payments, vehicle) {
  const from = vehicle?.fin_fuel_from ? String(vehicle.fin_fuel_from).slice(0, 10) : null
  const mine = (payments || []).filter(p => p.vehicle_id === vehicle?.id)
  const waiting = [], older = [], notFuel = []
  for (const p of mine) {
    if (p.not_fuel) notFuel.push(p)
    else if (from && String(p.paid_on) >= from) waiting.push(p)
    else older.push(p)
  }
  return { waiting, older, notFuel }
}

// Waiting payments as fill-shaped rows (no odometer) with litres estimated from the
// published price of that day. litres is null when no price is known for the date.
export function pendingFills(waiting, prices) {
  return (waiting || []).map(p => {
    const price = priceOn(prices, p.paid_on)
    const cost = num(p.amount_kes)
    const litres = price && cost > 0 ? round3(cost / num(price.price_per_litre_kes)) : null
    return {
      id: `fin:${p.transaction_id}`,
      pending: true,
      transaction_id: p.transaction_id,
      vehicle_id: p.vehicle_id,
      logged_at: String(p.paid_on),
      occurred_at: p.occurred_at,
      total_cost_kes: cost,
      volume_litres: litres ?? 0,
      litres_known: litres != null,
      price_per_litre_kes: price ? num(price.price_per_litre_kes) : null,
      station: p.payee || null,
      mpesa_ref: p.mpesa_ref || null,
    }
  })
}

// For distance-based maths (L/100 km, KES/km): a fill without an odometer reading is
// fuel bought for the distance up to the NEXT reading, so its litres and cost are added
// to the first logged fill dated after it. Payments after the newest reading cannot be
// placed yet and are returned as `unplaced`. `logsDesc` is newest-first; the result
// keeps that order and never mutates the input rows.
export function foldPending(logsDesc, pending) {
  const logs = (logsDesc || []).map(l => ({ ...l }))
  const unplaced = []
  for (const p of pending || []) {
    let target = null
    for (const l of logs) {             // the earliest logged fill dated after p
      const d = String(l.logged_at)
      if (d > p.logged_at && (!target || d < String(target.logged_at))) target = l
    }
    if (!target) { unplaced.push(p); continue }
    target.volume_litres = num(target.volume_litres) + num(p.volume_litres)
    target.total_cost_kes = num(target.total_cost_kes) + num(p.total_cost_kes)
    target.carried = (target.carried || 0) + 1
  }
  return { logs, unplaced }
}

export function sumPending(rows) {
  let kes = 0, litres = 0
  for (const r of rows || []) { kes += num(r.total_cost_kes); litres += num(r.volume_litres) }
  return { count: (rows || []).length, kes, litres }
}

// Dashboard reminder for one car: Fin payments still missing an odometer photo, and
// photos not yet logged (waiting for their payment, or needing a check). null when
// there is nothing to do.
export function photoReminder(waiting, photos) {
  const missing = waiting || []
  const open = (photos || []).filter(p => !p.fuel_log_id)
  const check = open.filter(p => p.status === 'check').length
  const waitingPay = open.filter(p => p.status === 'waiting_payment').length
  if (!missing.length && !check && !waitingPay) return null
  const oldest = missing.map(p => String(p.paid_on)).sort()[0] || null
  const parts = []
  if (missing.length) parts.push(`${missing.length} Fin payment${missing.length === 1 ? '' : 's'} missing a photo${oldest ? ` (oldest ${oldest})` : ''}`)
  if (check) parts.push(`${check} photo${check === 1 ? '' : 's'} to check`)
  if (waitingPay) parts.push(`${waitingPay} photo${waitingPay === 1 ? '' : 's'} waiting for a payment`)
  return { missing: missing.length, oldest, check, waitingPay, text: parts.join(' · ') }
}
