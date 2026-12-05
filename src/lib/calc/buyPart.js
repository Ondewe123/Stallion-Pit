// Pure logic for "tick when bought" on the To buy page. No React/Supabase deps.
//
// Buying a To buy item always leaves one parts row with status 'Purchased' (the Parts log
// is the one place spend is counted), and changes the item's source so it leaves the list:
//   wish   — the Wanted parts row itself becomes Purchased (no new row); the page only offers
//            this once the part is on a job, but the logic still handles it
//   job    — a new Purchased parts row; the job's work_order_parts line keeps status
//            'Planned' but gets parts_id (so closing the job does not copy it again) and the
//            price; closing the job later marks that parts row Fitted
//   due    — a new Purchased parts row tagged [to-buy:due:<schedule id>]; the reminder stays
//            on the Maintenance page but leaves To buy until it is next completed
//   snag   — a new Purchased parts row tagged [to-buy:snag:<snag_ipc_parts id>]

const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v))

export const BUY_TAG_RE = /\[to-buy:(due|snag):([0-9a-f-]+)\]/gi

// The tag written into parts.notes for a due reminder or snag part, or null for other sources.
export function buyTag(item) {
  if (item.source === 'due' && item.scheduleId) return `[to-buy:due:${item.scheduleId}]`
  if (item.source === 'snag' && item.key) return `[to-buy:snag:${item.key.replace(/^snag-/, '')}]`
  return null
}

// What the Bought form starts with: the item's quantity and unit price where known, and a
// name for due reminders (the first sentence of "parts needed", else the reminder's name).
export function buyDefaults(item) {
  let qty = num(item.qty) ?? 1
  const unit = item.cost != null && qty > 0 ? Math.round(item.cost / qty) : null
  let name = item.name
  if (item.source === 'due' && item.detail) {
    name = String(item.detail).split(/\.\s/)[0].trim()
    const m = name.match(/\bx\s?(\d+)\b/i) // "Spark plug x4" → 4
    if (m) qty = Number(m[1])
  }
  return { name, qty, unitKes: unit, shop: '' }
}

// buildBuyWrites(item, form, today) → { insertPart, updatePart, updateWoPart } (each optional)
//  - item: a buildToBuy item
//  - form: { name, qty, unitKes, shop, date }
//  - today: 'YYYY-MM-DD', used when form.date is blank
// Throws when the quantity is not a positive number. The price may be left blank.
export function buildBuyWrites(item, form = {}, today = null) {
  const qty = num(form.qty)
  if (qty == null || qty <= 0) throw new Error('Enter how many you bought')
  const unit = num(form.unitKes)
  const unitKes = unit != null && unit > 0 ? unit : null
  const total = unitKes != null ? unitKes * qty : null
  const date = form.date || today
  const shop = form.shop?.trim() || null
  const priced = { quantity: qty, unit_cost_kes: unitKes, total_cost_kes: total }

  if (item.source === 'wish' || (item.source === 'job' && item.partId)) {
    return {
      updatePart: { id: item.partId, patch: { ...priced, status: 'Purchased', purchased_at: date, supplier: shop } },
    }
  }

  const name = form.name?.trim() || item.name
  const insertPart = {
    vehicle_id: item.vehicleId,
    purchased_at: date,
    part_name: name,
    part_number: item.partNumber || null,
    brand: item.brand || null,
    ...priced,
    supplier: shop,
    status: 'Purchased',
    work_order_id: item.source === 'job' ? item.jobId : null,
    notes: buyTag(item),
  }

  if (item.source === 'job') {
    return {
      insertPart,
      updateWoPart: { id: item.key.replace(/^job-/, ''), patch: priced },
    }
  }
  return { insertPart }
}

// Collect the due-reminder and snag-part ids already bought, from Purchased / In Stock parts
// rows. A due reminder only counts as bought if the part was bought after the reminder was
// last done (so next time it comes due it shows again).
//  - parts: parts rows with notes, status, purchased_at
//  - schedules: maintenance_schedules rows (for last_done_date)
// Returns { due: Set<scheduleId>, snag: Set<snagIpcPartId> }.
export function boughtFromParts(parts = [], schedules = []) {
  const lastDone = Object.fromEntries(schedules.map(s => [s.id, s.last_done_date || null]))
  const due = new Set()
  const snag = new Set()
  for (const p of parts) {
    if (!['Purchased', 'In Stock'].includes(p.status) || !p.notes) continue
    for (const m of String(p.notes).matchAll(BUY_TAG_RE)) {
      const [, kind, id] = m
      if (kind.toLowerCase() === 'snag') snag.add(id)
      else if (!lastDone[id] || String(p.purchased_at || '') >= String(lastDone[id])) due.add(id)
    }
  }
  return { due, snag }
}
