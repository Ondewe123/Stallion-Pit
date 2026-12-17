// Positive observations only. Saved scan rows do not prove clean module coverage.
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Nairobi', dateStyle: 'short' })
const scanDay = scannedAt => Number.isFinite(Date.parse(scannedAt)) ? dayFormat.format(new Date(scannedAt)) : null
const datePattern = /^\d{4}-\d{2}-\d{2}$/
function observationKey(row) {
  const code = String(row?.code || '').trim().toUpperCase()
  const module = String(row?.module || '').trim().toLowerCase().replace(/\s+/g, ' ')
  if (!/^(?:[PBCU][0-9A-F]{4,6}|\d{5,6})$/.test(code) || !module || /^(other|unknown|unspecified|n\/a)$/.test(module)) return null
  // An explicit controller address is more reliable than tool-specific labels.
  const address = module.match(/^([0-9a-f]{2})(?:$|[\s:-])/i)?.[1]
  return `${address ? 'address:' + address : 'label:' + module}|${code}`
}
const hasFault = row => !row.cleared || row.returned === true

export function scanSnagRecurrences(vehicleId, snags, scans, codes) {
  if (!vehicleId) return []
  const index = new Map(scans.filter(scan => scan.id && scan.vehicle_id === vehicleId).map(scan=>[scan.id,scan]))
  const observations = codes.flatMap(observation=>{
    const scan=index.get(observation.scan_id), key=observationKey(observation)
    const day=scanDay(scan?.scanned_at)
    return observation.id && observation.vehicle_id===vehicleId && key && day
      ? [{observation,scan,key,scanDay:day}]
      : []
  }).sort((a,b)=>Date.parse(b.scan.scanned_at)-Date.parse(a.scan.scanned_at) || a.observation.id.localeCompare(b.observation.id))
  const ownerSnags = snags.filter(s=>s.vehicle_id===vehicleId)
  const linksByKey = new Map()
  for (const row of observations) {
    if (!row.observation.snag_id) continue
    if (!linksByKey.has(row.key)) linksByKey.set(row.key,new Set())
    linksByKey.get(row.key).add(row.observation.snag_id)
  }
  return ownerSnags.flatMap(snag=>{
    if (snag.status!=='Resolved' || !datePattern.test(snag.resolved_at || '')) return []
    const earlier=new Set(observations.filter(row=>row.observation.snag_id===snag.id && row.scanDay<=snag.resolved_at).map(row=>row.key))
    const match=observations.find(row=>{
      const o=row.observation
      if (row.scanDay<=snag.resolved_at || !earlier.has(row.key) || !hasFault(o)) return false
      return o.snag_id ? o.snag_id===snag.id : linksByKey.get(row.key)?.size===1
    })
    return match ? [{snag,...match}] : []
  }).sort((a,b)=>Date.parse(b.scan.scanned_at)-Date.parse(a.scan.scanned_at))
}

export function verifyObservation(candidate, observation, scan) {
  return !!(observation && scan && candidate.observation.id===observation.id && candidate.scan.id===scan.id
    && observation.vehicle_id===candidate.snag.vehicle_id && scan.vehicle_id===candidate.snag.vehicle_id
    && observation.scan_id===scan.id && scan.scanned_at===candidate.scan.scanned_at
    && observationKey(observation)===candidate.key && hasFault(observation)
    && String(observation.snag_id || '')===String(candidate.observation.snag_id || ''))
}

export function recurrencePatch({ snag, observation, scan, scanDay: day }) {
  const entry=`Reopened after scan review. Previous resolution: ${snag.resolved_at}. ${observation.code} · ${observation.module} on ${day} (scan ${scan.id}).`
  return {
    status:'Open',
    resolved_at:null,
    resolution_note:snag.resolution_note ? snag.resolution_note + '\n\n' + entry : entry,
  }
}
