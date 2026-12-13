import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { fetchAllRows } from '../lib/supabase/fetchAllRows'
import { rankIpcParts, collapseSupersededIpcParts } from '../lib/ipc/snagParts'
import { sortByVehicleOptions } from '../lib/ipc/optionCodes'
import { partInput, toJobPartRow, toWantedPartRow, ipcDefaultQty } from '../lib/calc/addPart'
import { localToday } from '../lib/dates'
import '../styles/addpart.css'

const RESULTS_SHOWN = 15
const WANTED = 'wanted'

// IPC rows for a vehicle, cached per vehicle for the session (the catalogue is ~9k rows).
// The promise is cached, so a second panel (or a re-render) shares the same request.
const ipcCache = new Map()
function loadIpc(vehicleId) {
  if (!ipcCache.has(vehicleId)) {
    const p = fetchIpc(vehicleId)
    p.catch(() => ipcCache.delete(vehicleId)) // let a later open retry after a failure
    ipcCache.set(vehicleId, p)
  }
  return ipcCache.get(vehicleId)
}
async function fetchIpc(vehicleId) {
  const { data: cat, error: e1 } = await supabase.from('ipc_catalogs').select('id').eq('vehicle_id', vehicleId).maybeSingle()
  if (e1) throw e1
  if (!cat) return []
  const { data, error: e2 } = await fetchAllRows(() => supabase
    .from('ipc_parts')
    .select('id, branch, catalog_group, group_name, subgroup, diagram_title, item_no, part_number, replacement_numbers, quantity, name, usage, remarks')
    .eq('catalog_id', cat.id)
    .order('part_number')
    .order('id'))
  if (e2) throw e2
  return collapseSupersededIpcParts(data || [])
}

// Add a part to an open job (Planned) or to the wish list (Wanted, no job), either picked from the
// car's IPC or typed by hand.
//  - vehicles: cars to choose from (one car hides the picker)
//  - initialVehicleId: preselected car
//  - jobs: open work orders [{ id, title, vehicle_id }] offered as targets
//  - fixedJobId: add straight to this job (no target picker, no Wanted option)
//  - onAdded(): called after each successful add
export default function AddPartPanel({ vehicles = [], initialVehicleId, jobs = [], fixedJobId = null, onAdded, onClose }) {
  const [vehicleId, setVehicleId] = useState(initialVehicleId || vehicles[0]?.id || '')
  const [target, setTarget] = useState(fixedJobId || WANTED)
  const [mode, setMode] = useState('ipc')
  const [ipc, setIpc] = useState({ vehicleId: null, rows: [], error: null })  // last result, for ipc.vehicleId
  const [query, setQuery] = useState('')
  const [qtyById, setQtyById] = useState({})
  const [added, setAdded] = useState({})
  const [manual, setManual] = useState({ name: '', partNumber: '', quantity: '1', unitKes: '' })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  const carJobs = jobs.filter(j => j.vehicle_id === vehicleId)
  const targetLabel = target === WANTED ? 'the wish list' : (jobs.find(j => j.id === target)?.title || 'the job')

  useEffect(() => {
    if (mode !== 'ipc' || !vehicleId) return
    let alive = true
    loadIpc(vehicleId)
      .then(rows => { if (alive) setIpc({ vehicleId, rows, error: null }) })
      .catch(e => { if (alive) setIpc({ vehicleId, rows: [], error: e.message || String(e) }) })
    return () => { alive = false }
  }, [mode, vehicleId])
  // Until this car's result arrives, show "loading" and no rows from another car.
  const ipcReady = ipc.vehicleId === vehicleId
  // Same option-code rule as the IPC page: lines that don't fit this car are greyed and listed last.
  const car = vehicles.find(v => v.id === vehicleId)
  const optionCodes = car?.option_codes
  const absentCodes = car?.option_codes_absent
  const ipcRows = useMemo(() => (ipcReady ? ipc.rows : []), [ipcReady, ipc.rows])

  const results = useMemo(() => (
    query.trim().length < 2 ? [] : sortByVehicleOptions(
      rankIpcParts(ipcRows, { query, useSmartContext: false }),
      { option_codes: optionCodes, option_codes_absent: absentCodes },
    ).slice(0, RESULTS_SHOWN)
  ), [ipcRows, query, optionCodes, absentCodes])

  const changeCar = (id) => {
    setVehicleId(id); setAdded({}); setMessage(null)
    if (!fixedJobId) setTarget(WANTED)
  }

  const write = async (input) => {
    if (!input) { setMessage({ type: 'error', text: 'Give the part a name.' }); return false }
    setBusy(true); setMessage(null)
    const { error } = target === WANTED
      ? await supabase.from('parts').insert([toWantedPartRow(input, vehicleId, localToday())])
      : await supabase.from('work_order_parts').insert([toJobPartRow(input, target)])
    setBusy(false)
    if (error) { setMessage({ type: 'error', text: 'Could not add it: ' + error.message }); return false }
    setMessage({ type: 'success', text: `Added ${input.qty} × ${input.name} to ${targetLabel}.` })
    onAdded?.()
    return true
  }

  const addIpc = async (part) => {
    if (await write(partInput({ ipcPart: part }, { quantity: qtyById[part.id] }))) setAdded(a => ({ ...a, [part.id]: true }))
  }
  const addManual = async (e) => {
    e.preventDefault()
    if (await write(partInput({ name: manual.name, partNumber: manual.partNumber }, manual))) {
      setManual({ name: '', partNumber: '', quantity: '1', unitKes: '' })
    }
  }

  return (
    <section className="addpart card" aria-label="Add a part">
      <div className="addpart-head">
        <h3>Add a part</h3>
        <div className="toggle-group" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'ipc'} className={`toggle-btn ${mode === 'ipc' ? 'toggle-btn-active' : ''}`} onClick={() => setMode('ipc')}>Search IPC</button>
          <button type="button" role="tab" aria-selected={mode === 'manual'} className={`toggle-btn ${mode === 'manual' ? 'toggle-btn-active' : ''}`} onClick={() => setMode('manual')}>Type it in</button>
        </div>
        {onClose && <button type="button" className="row-btn addpart-close" onClick={onClose}>Close</button>}
      </div>

      <div className="addpart-targets">
        {vehicles.length > 1 && (
          <label>Car
            <select value={vehicleId} onChange={e => changeCar(e.target.value)}>
              {vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
        )}
        {!fixedJobId && (
          <label>Add to
            <select value={target} onChange={e => setTarget(e.target.value)}>
              <option value={WANTED}>Wish list (no job yet)</option>
              {carJobs.map(j => <option key={j.id} value={j.id}>Job: {j.title}</option>)}
            </select>
          </label>
        )}
      </div>

      {message && <div className={message.type === 'error' ? 'form-error' : 'form-success'}>{message.text}</div>}

      {mode === 'ipc' ? (
        <div className="addpart-ipc">
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} autoFocus
            placeholder="Name or part number, e.g. brake pad or A0024205120" aria-label="Search the IPC" />
          {!ipcReady && <p className="addpart-note">Loading the IPC…</p>}
          {ipcReady && ipc.error && <div className="form-error">Could not load the IPC: {ipc.error}</div>}
          {ipcReady && !ipc.error && ipcRows.length === 0 && (
            <p className="addpart-note">This car has no IPC loaded. Use “Type it in”.</p>
          )}
          {ipcRows.length > 0 && query.trim().length >= 2 && results.length === 0 && (
            <p className="addpart-note">No IPC match for “{query}”. The IPC has no engine groups (plugs, filters), so type those in.</p>
          )}
          {results.length > 0 && (
            <ul className="addpart-results">
              {results.map(p => (
                <li key={p.id} className={p.optionMisfit ? 'ipc-part-misfit' : undefined}>
                  <div className="addpart-result-main">
                    <strong className="mono">{p.part_number}</strong>
                    <span>{p.name}</span>
                    <small>{[`${p.catalog_group}/${p.subgroup}`, p.diagram_title, p.usage, p.remarks].filter(Boolean).join(' · ')}</small>
                    {p.optionMisfit && <span className="ipc-misfit-tag">Not for this car: {p.optionMisfit}</span>}
                  </div>
                  <input type="number" min="1" aria-label={`Quantity of ${p.part_number}`} className="addpart-qty"
                    value={qtyById[p.id] ?? ipcDefaultQty(p)} onChange={e => setQtyById(q => ({ ...q, [p.id]: e.target.value }))} />
                  <button type="button" className={`row-btn ${added[p.id] ? 'addpart-added' : 'addpart-add'}`} disabled={busy} onClick={() => addIpc(p)}>
                    {added[p.id] ? 'Added ✓' : 'Add'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <form className="addpart-manual" onSubmit={addManual}>
          <label className="addpart-name">Part name *<input value={manual.name} onChange={e => setManual(m => ({ ...m, name: e.target.value }))} required placeholder="e.g. Spark plug NGK BCP6E" /></label>
          <label>Part number<input value={manual.partNumber} onChange={e => setManual(m => ({ ...m, partNumber: e.target.value }))} placeholder="optional" /></label>
          <label>Qty<input type="number" min="1" value={manual.quantity} onChange={e => setManual(m => ({ ...m, quantity: e.target.value }))} /></label>
          <label>KES each<input type="number" min="0" value={manual.unitKes} onChange={e => setManual(m => ({ ...m, unitKes: e.target.value }))} placeholder="optional" /></label>
          <button type="submit" className="btn-primary addpart-submit" disabled={busy}>{busy ? 'Adding…' : 'Add'}</button>
        </form>
      )}
    </section>
  )
}
