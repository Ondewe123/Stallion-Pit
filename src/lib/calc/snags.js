// Open-snag ordering for the dashboard: most severe first, then oldest first.
// Pure, no React/Supabase.

const SEVERITY_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 }

const rank = s => SEVERITY_RANK[s?.severity] ?? 4

export function sortSnagsBySeverity(snags) {
  return [...(snags || [])].sort((a, b) =>
    rank(a) - rank(b) || String(a.reported_at || '').localeCompare(String(b.reported_at || '')))
}

// Fields loaded alongside a snag for display (joined tables), never columns of
// the snags table itself. Sending one back on save makes Supabase refuse it.
const SNAG_EMBEDS = ['ipcParts', 'snag_ipc_parts', 'work_orders']

const isEmbedded = (value) =>
  value !== null && typeof value === 'object' &&
  (!Array.isArray(value) || value.some(item => item !== null && typeof item === 'object'))

// The row to insert or update in `snags`: snag columns only, blanks as null.
export function snagRowForSave(form, vehicleId) {
  const out = { ...form }
  SNAG_EMBEDS.forEach(key => { delete out[key] })
  Object.keys(out).forEach(key => {
    if (isEmbedded(out[key])) delete out[key]
    else if (out[key] === '') out[key] = null
  })
  if (Array.isArray(out.conditions) && out.conditions.length === 0) out.conditions = null
  out.vehicle_id = vehicleId
  return out
}
