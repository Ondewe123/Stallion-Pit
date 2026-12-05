// Pure row builders for "add a part" — from an IPC part or typed by hand — to either an open
// job (work_order_parts, status Planned) or the To buy list (parts, status Wanted).
// No React/Supabase deps, so the exact rows written are unit-tested.

const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v))

// Default quantity for an IPC row: its catalogue quantity when it is a plain number, else 1.
export function ipcDefaultQty(part) {
  const q = num(part?.quantity)
  return q && q > 0 ? q : 1
}

// Normalise what the user picked/typed into one shape.
// source: { ipcPart } or { name, partNumber }. Returns null when there is no name.
export function partInput(source, { quantity, unitKes } = {}) {
  const ipc = source?.ipcPart || null
  const name = String(ipc ? (ipc.name || ipc.part_number || '') : (source?.name || '')).trim()
  if (!name) return null
  const qty = num(quantity) && num(quantity) > 0 ? num(quantity) : (ipc ? ipcDefaultQty(ipc) : 1)
  const unit = num(unitKes) && num(unitKes) > 0 ? num(unitKes) : null
  return {
    name,
    partNumber: (ipc ? ipc.part_number : String(source?.partNumber || '').trim()) || null,
    ipcPartId: ipc?.id || null,
    brand: ipc ? 'IPC' : null,
    qty,
    unit,
    total: unit != null ? unit * qty : null,
  }
}

// A planned line on a work order.
export function toJobPartRow(input, workOrderId) {
  return {
    work_order_id: workOrderId,
    ipc_part_id: input.ipcPartId,
    part_name: input.name,
    part_number: input.partNumber,
    brand: input.brand,
    status: 'Planned',
    quantity: input.qty,
    unit_cost_kes: input.unit,
    total_cost_kes: input.total,
  }
}

// A Wanted row in the Parts log. purchased_at is NOT NULL in the schema, so it carries the
// date the part was put on the list. total_cost_kes stays null on purpose: Parts "Total spent"
// and the dashboard spend sum total_cost_kes, and a part not yet bought is not spend. The
// To buy list prices it from unit × quantity instead.
export function toWantedPartRow(input, vehicleId, today) {
  return {
    vehicle_id: vehicleId,
    purchased_at: today,
    part_name: input.name,
    part_number: input.partNumber,
    ipc_part_id: input.ipcPartId,
    quantity: input.qty,
    unit_cost_kes: input.unit,
    total_cost_kes: null,
    status: 'Wanted',
    notes: 'Added from the To buy list',
  }
}
