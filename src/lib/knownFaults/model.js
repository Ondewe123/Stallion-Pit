// Known faults: model-wide problems other owners report, kept per car.
export const CONFIDENCE = ['High', 'Medium', 'Low', 'Inference']
export const STATUSES = ['Watch', 'Suspected', 'Confirmed', 'Ruled out']
export const SYSTEMS = ['Engine', 'Engine management', 'Gearbox', 'Steering', 'Suspension', 'Brakes', 'Electrics', 'Lights', 'Body', 'Heating / A/C', 'Other']

export const CONFIDENCE_BADGE = { High: 'badge-green', Medium: 'badge-gold', Low: 'badge-amber', Inference: 'badge' }
export const STATUS_STAMP = { Confirmed: 'stamp-high', Suspected: 'stamp-medium', Watch: 'stamp-low', 'Ruled out': 'stamp-done' }

const STATUS_ORDER = { Confirmed: 0, Suspected: 1, Watch: 2, 'Ruled out': 3 }
const CONF_ORDER = { High: 0, Medium: 1, Low: 2, Inference: 3 }

// Faults tied to the car's own problem come first, then by how sure the owners are.
export function sortFaults(faults) {
  return [...faults].sort((a, b) =>
    (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9)
    || (CONF_ORDER[a.confidence] ?? 9) - (CONF_ORDER[b.confidence] ?? 9)
    || String(a.title).localeCompare(String(b.title)))
}

// [{ system, faults }] in SYSTEMS order, unknown systems after, "Other" for blanks.
export function groupBySystem(faults) {
  const map = new Map()
  for (const f of faults) {
    const key = f.system?.trim() || 'Other'
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(f)
  }
  const rank = s => { const i = SYSTEMS.indexOf(s); return i === -1 ? SYSTEMS.length - 1.5 : i }
  return [...map.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([system, list]) => ({ system, faults: sortFaults(list) }))
}

export function matchesFaultQuery(f, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [f.title, f.system, f.symptoms, f.causes, f.fix, f.notes, ...(f.part_numbers || [])]
    .some(v => v && String(v).toLowerCase().includes(q))
}

// "1. a\n2. b" or "- a" lines → ['a', 'b'].
export function lines(text) {
  return String(text || '').split('\n').map(l => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean)
}

// Text box value "a, b\nc" → ['a', 'b', 'c'].
export function parsePartNumbers(text) {
  return String(text || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean)
}

// "label | url" per line ⇄ [{ label, url }].
export function parseSources(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const bar = l.lastIndexOf('|')
    const label = bar === -1 ? '' : l.slice(0, bar).trim()
    const url = (bar === -1 ? l : l.slice(bar + 1)).trim()
    return { label: label || url, url }
  })
}
export function formatSources(sources) {
  return (Array.isArray(sources) ? sources : []).map(s => (s.label && s.label !== s.url ? `${s.label} | ${s.url}` : s.url || '')).join('\n')
}

export const isWebLink = url => /^https?:\/\//i.test(String(url || ''))

// Faults linked to each snag: { [snagId]: [fault, ...] }.
export function faultsBySnag(faults) {
  const out = {}
  for (const f of faults || []) if (f.snag_id) (out[f.snag_id] ||= []).push(f)
  for (const k of Object.keys(out)) out[k] = sortFaults(out[k])
  return out
}
