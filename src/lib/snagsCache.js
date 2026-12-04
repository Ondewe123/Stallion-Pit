// Last-loaded copy of a vehicle's snags (and their procedure runs), kept on this device so the
// Snags page still shows something with no signal. Pure apart from the storage passed in.

const snagsKey = vehicleId => `sp-snags:${vehicleId}`
const runsKey = vehicleId => `sp-snag-runs:${vehicleId}`

function read(storage, key) {
  const raw = storage?.get(key)
  if (!raw) return null
  try { return JSON.parse(raw) } catch { return null }
}

export function saveSnags(storage, vehicleId, rows) {
  if (!storage || !vehicleId) return false
  return storage.set(snagsKey(vehicleId), JSON.stringify(rows || []))
}

export function loadSnags(storage, vehicleId) {
  const rows = vehicleId ? read(storage, snagsKey(vehicleId)) : null
  return Array.isArray(rows) ? rows : null
}

export function saveSnagRuns(storage, vehicleId, map) {
  if (!storage || !vehicleId) return false
  return storage.set(runsKey(vehicleId), JSON.stringify(map || {}))
}

export function loadSnagRuns(storage, vehicleId) {
  const map = vehicleId ? read(storage, runsKey(vehicleId)) : null
  return map && typeof map === 'object' && !Array.isArray(map) ? map : null
}

// The runner keeps its last copy of each run under this key (see ProcedureRun.jsx).
export const runCacheKey = runId => `sp-proc-run:${runId}`

// Runs started since the Snags list was last saved are missing from that copy. If such a run
// still has ticks waiting on this phone, add it from the runner's own saved copy so the
// snag chip can show it with no signal.
export function withQueuedRuns(runsBySnag, storage, queuedIds) {
  const known = new Set(Object.values(runsBySnag || {}).flat().map(r => r.id))
  let out = runsBySnag || {}
  for (const id of queuedIds || []) {
    if (known.has(id)) continue
    const saved = read(storage, runCacheKey(id))
    const run = saved?.run
    if (!run?.snag_id) continue
    const row = { id: run.id, snag_id: run.snag_id, status: run.status, procedures: { title: run.procedures?.title }, procedure_run_steps: run.procedure_run_steps || [] }
    out = { ...out, [run.snag_id]: [row, ...(out[run.snag_id] || [])] }
  }
  return out
}
