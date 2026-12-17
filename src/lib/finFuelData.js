// Loads Fin fuel payments that no fill accounts for yet, plus the published pump
// prices. Never throws: when Fin or the function is unavailable the Fuel log simply
// shows no waiting payments.
import { supabase } from './supabase'

export async function fetchFinFuel() {
  try {
    const [pay, prices] = await Promise.all([
      supabase.rpc('fin_fuel_payments'),
      supabase.from('fuel_prices').select('effective_from, price_per_litre_kes, region, grade').eq('grade', 'super').eq('region', 'Nairobi'),
    ])
    return { payments: pay.error ? [] : (pay.data || []), prices: prices.error ? [] : (prices.data || []) }
  } catch {
    return { payments: [], prices: [] }
  }
}

// Mark a Fin payment as not fuel (stored in Stallion Pit only), or undo the mark.
export async function setNotFuel(transactionId, notFuel) {
  const q = supabase.from('fin_fuel_not_fuel')
  const { error } = notFuel
    ? await q.insert([{ transaction_id: transactionId }])
    : await q.delete().eq('transaction_id', transactionId)
  return error ? error.message : null
}
