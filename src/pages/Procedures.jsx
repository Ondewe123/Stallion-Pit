import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { normaliseVin, planImport } from '../lib/procedures/importPlan'
import {
  addPartToSnag, applyImport, deleteProcedure, findByExternalKey, getProcedure, listProcedures,
  getStepImageUrl, listVehiclesWithVin, loadIpcPartsForNumbers, setProcedureStatus, startRun, updateStep,
} from '../lib/procedures/api'
import { groupByChapter, loadPins, matchesQuery, pinnedOnTop, savePins } from '../lib/procedures/organise'
import '../styles/procedures.css'
import { useSubView } from '../lib/useSubView'

const LIST_STATE_KEY = 'sp.procedureList'
function readListState() {
  try { return JSON.parse(sessionStorage.getItem(LIST_STATE_KEY) || '{}') || {} } catch { return {} }
}
function writeListState(state) {
  try { sessionStorage.setItem(LIST_STATE_KEY, JSON.stringify(state)) } catch { /* ignore */ }
}

const SOURCE_BADGE = { haynes: 'badge-gold', wis: 'badge-green', other: 'badge' }
const msg = e => e?.message || String(e)

function SourceBadges({ sources }) {
  return (sources || []).map(s => (
    <span key={s.ref} className={`badge ${SOURCE_BADGE[s.kind] || 'badge'}`} title={s.citation} style={{ marginRight: 4 }}>
      {s.kind === 'wis' ? 'WIS' : s.kind === 'haynes' ? 'Haynes' : 'Other'}
    </span>
  ))
}

// Manual figure for a step. The bucket is private, so we ask for a short-lived signed URL.
function StepImage({ path, caption }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    getStepImageUrl(path).then(({ data, error }) => {
      if (!live) return
      if (error || !data?.signedUrl) setFailed(true); else setUrl(data.signedUrl)
    })
    return () => { live = false }
  }, [path])
  if (failed) return <div className="proc-source">Picture could not be loaded.</div>
  if (!url) return <div className="proc-source">Loading picture…</div>
  return (
    <figure className="proc-figure">
      <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={caption || 'Manual figure'} loading="lazy" /></a>
      {caption && <figcaption className="proc-source">{caption}</figcaption>}
    </figure>
  )
}

function ImportPreview({ plan, onConfirm, onCancel, busy }) {
  return (
    <div className="card proc-preview">
      <div className="form-section-title">Import preview</div>
      <p><strong>{plan.procedureRow.title}</strong> {plan.isReimport && <span className="badge badge-amber">re-import</span>}</p>
      <ul className="proc-preview-list">
        <li>{plan.stepRows.length} steps · {plan.verifyCount} marked “verify”</li>
        <li>Parts: {plan.partsResolved} linked to IPC{plan.partsUnresolved.length ? `, ${plan.partsUnresolved.length} not in IPC (${plan.partsUnresolved.join(', ')})` : ''}</li>
        <li>Sources: {plan.procedureRow.sources.map(s => s.citation).join('; ')}</li>
      </ul>
      {plan.warnings.length > 0 && (
        <div className="proc-warning">
          {plan.warnings.map(w => <div key={w}>⚠ {w}</div>)}
        </div>
      )}
      <div className="form-actions">
        <button className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="btn-primary proc-btn-inline" onClick={onConfirm} disabled={busy}>{busy ? 'Saving…' : plan.isReimport ? 'Replace procedure' : 'Import'}</button>
      </div>
    </div>
  )
}

function StepEditor({ step, onSave, onCancel }) {
  const [text, setText] = useState(step.text)
  const [caution, setCaution] = useState(step.caution || '')
  const [torque, setTorque] = useState(step.torque_nm ?? '')
  const [verify, setVerify] = useState(step.verify)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const save = async () => {
    const torqueNum = torque === '' ? null : Number(torque)
    if (torqueNum !== null && !Number.isFinite(torqueNum)) { setError('Torque must be a number'); return }
    setBusy(true); setError(null)
    try {
      const { error: e } = await onSave({ text: text.trim(), caution: caution.trim() || null, torque_nm: torqueNum, verify })
      if (e) setError(msg(e))
    } catch (e) {
      setError(msg(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="proc-step-editor">
      {error && <div className="form-error">{error}</div>}
      <div className="form-group"><label>Instruction</label><textarea rows={3} value={text} onChange={e => setText(e.target.value)} /></div>
      <div className="form-group"><label>Caution</label><input value={caution} onChange={e => setCaution(e.target.value)} /></div>
      <div className="form-row-2">
        <div className="form-group"><label>Torque (Nm)</label><input inputMode="decimal" value={torque} onChange={e => setTorque(e.target.value)} /></div>
        <div className="form-group"><label><input type="checkbox" checked={verify} onChange={e => setVerify(e.target.checked)} /> Needs verifying</label></div>
      </div>
      <div className="form-actions">
        <button className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="btn-primary proc-btn-inline" onClick={save} disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Save step'}</button>
      </div>
    </div>
  )
}

function ProcedureDetail({ id, snagContext, onBack, onUse, onChanged, starting }) {
  const [proc, setProc] = useState(null)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
  const [partMsg, setPartMsg] = useState({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error: e } = await getProcedure(id)
    if (e) setError(msg(e)); else setProc(data)
  }, [id])
  useEffect(() => { load() }, [load])

  if (error && !proc) return <div className="form-error">{error}</div>
  if (!proc) return <div className="placeholder-card"><p>Loading…</p></div>

  const sourceById = Object.fromEntries((proc.sources || []).map(s => [s.ref, s]))
  const phases = []
  for (const s of proc.procedure_steps) {
    const last = phases[phases.length - 1]
    if (last && last.phase === s.phase) last.steps.push(s); else phases.push({ phase: s.phase, steps: [s] })
  }

  const markChecked = async () => {
    setBusy(true); setError(null)
    try {
      const next = proc.status === 'checked' ? 'draft' : 'checked'
      const { error: e } = await setProcedureStatus(proc.id, next)
      if (e) setError(msg(e)); else { await load(); onChanged() }
    } finally { setBusy(false) }
  }

  const remove = async () => {
    setBusy(true); setError(null)
    try {
      const { error: e } = await deleteProcedure(proc.id)
      if (e) setError(msg(e))
      else { onChanged(); onBack() }
    } finally { setBusy(false); setConfirmDelete(false) }
  }

  const addPart = async part => {
    setPartMsg(m => ({ ...m, [part.id]: 'Adding…' }))
    try {
      const { error: e } = await addPartToSnag(snagContext.id, part.ipc_part_id, part.quantity)
      setPartMsg(m => ({ ...m, [part.id]: e ? `Failed: ${msg(e)}` : 'Added to snag ✓' }))
    } catch (e) {
      setPartMsg(m => ({ ...m, [part.id]: `Failed: ${msg(e)}` }))
    }
  }

  return (
    <div>
      <button className="btn-back" onClick={onBack}>← All procedures</button>
      {error && <div className="form-error">{error}</div>}
      <div className="proc-header">
        <h3>{proc.title}</h3>
        <div>
          <SourceBadges sources={proc.sources} />
          <span className={`badge ${proc.status === 'checked' ? 'badge-green' : 'badge-amber'}`}>{proc.status}</span>
        </div>
        {proc.summary && <p className="proc-summary">{proc.summary}</p>}
        {proc.ipc_catalog_group && <p className="proc-source">IPC group {proc.ipc_catalog_group}{proc.ipc_subgroup ? `/${proc.ipc_subgroup}` : ''} — see the IPC page</p>}
        <div className="row-actions" style={{ marginTop: 8 }}>
          {snagContext && <button className="btn-primary proc-btn-inline" disabled={starting} onClick={() => onUse(proc)}>{starting ? 'Starting…' : `Use on “${snagContext.title}”`}</button>}
          <button className="row-btn" onClick={markChecked} disabled={busy}>{proc.status === 'checked' ? 'Mark as draft' : 'Mark checked against source'}</button>
          {confirmDelete
            ? <><button className="row-btn row-btn-danger" onClick={remove} disabled={busy}>Confirm delete</button><button className="row-btn" onClick={() => setConfirmDelete(false)}>Cancel</button></>
            : <button className="row-btn row-btn-danger" onClick={() => setConfirmDelete(true)}>Delete</button>}
        </div>
      </div>

      {(proc.specs || []).length > 0 && (
        <div className="card proc-block">
          <div className="form-section-title">Specifications</div>
          <table className="data-table"><tbody>
            {proc.specs.map(s => (
              <tr key={s.label}>
                <td>{s.label}</td>
                <td className="mono">{s.value} {s.unit}</td>
                <td>{s.verify ? <span className="badge badge-amber">verify</span> : <span className="proc-source">{sourceById[s.source_ref]?.citation || ''}</span>}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}

      {((proc.tools || []).length > 0 || (proc.consumables || []).length > 0) && (
        <div className="card proc-block">
          {(proc.tools || []).length > 0 && <><div className="form-section-title">Tools</div><p>{proc.tools.join(' · ')}</p></>}
          {(proc.consumables || []).length > 0 && <><div className="form-section-title">Consumables</div>
            <ul className="proc-preview-list">{proc.consumables.map(c => <li key={c.name}><strong>{c.name}</strong>{c.spec ? ` — ${c.spec}` : ''}</li>)}</ul></>}
        </div>
      )}

      {(proc.procedure_parts || []).length > 0 && (
        <div className="card proc-block">
          <div className="form-section-title">Parts</div>
          <table className="data-table"><tbody>
            {proc.procedure_parts.map(p => (
              <tr key={p.id}>
                <td className="mono">{p.part_number}</td>
                <td>{p.name}{p.optional && <span className="badge" style={{ marginLeft: 6 }}>if needed</span>}{p.note && <div className="proc-source">{p.note}</div>}</td>
                <td className="mono">×{Number(p.quantity)}</td>
                <td>
                  {!p.ipc_part_id && <span className="badge badge-amber">not in IPC</span>}
                  {p.ipc_part_id && snagContext && (partMsg[p.id]
                    ? <span className="proc-source">{partMsg[p.id]}</span>
                    : <button className="row-btn" onClick={() => addPart(p)}>Add to snag</button>)}
                </td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}

      {phases.map(group => (
        <div key={`${group.phase}-${group.steps[0].step_no}`} className="card proc-block">
          <div className="form-section-title">{group.phase}</div>
          {group.steps.map(s => (
            <div key={s.id} className="proc-step">
              <div className="proc-step-no">{s.step_no}</div>
              <div className="proc-step-body">
                {editing === s.id ? (
                  <StepEditor step={s} onCancel={() => setEditing(null)} onSave={async patch => {
                    const res = await updateStep(s.id, patch)
                    if (!res.error) { setEditing(null); await load() }
                    return res
                  }} />
                ) : (
                  <>
                    {s.branch_note && <div className="proc-branch">{s.branch_note}</div>}
                    <div>{s.text}</div>
                    {s.caution && <div className="proc-caution">⚠ {s.caution}</div>}
                    {s.image_path && <StepImage path={s.image_path} caption={s.image_caption} />}
                    <div className="proc-meta">
                      {s.torque_nm != null && <span className="proc-torque">{Number(s.torque_nm)} Nm{s.torque_item ? ` · ${s.torque_item}` : ''}</span>}
                      {s.verify && <span className="badge badge-amber">verify</span>}
                      {s.edited_at && <span className="badge">edited</span>}
                      {s.measure_label && <span className="badge">records: {s.measure_label}</span>}
                      <span className="proc-source">{sourceById[s.source_ref]?.kind === 'wis' ? 'WIS' : sourceById[s.source_ref]?.kind === 'haynes' ? 'Haynes' : ''} {s.source_detail || ''}</span>
                      <button className="row-btn" onClick={() => setEditing(s.id)}>Edit</button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function ProcedureRow({ p, pinned, onOpen, onTogglePin, onUse, busy, snagContext }) {
  return (
    <li className="proc-row">
      <button className="proc-row-main" title={p.title} onClick={() => onOpen(p.id)}>
        {p.section && <span className="proc-row-sec">{p.section}</span>}
        <span className="proc-row-title">{p.shortTitle || p.title}</span>
      </button>
      <span className="proc-row-meta">
        {p.openRunCount > 0 && <span className="badge badge-gold">in progress</span>}
        {p.verifyCount > 0 && <span className="proc-row-verify" title="Steps marked verify">{p.verifyCount} verify</span>}
        <span className="proc-row-steps">{p.stepCount} steps</span>
        {p.status === 'checked'
          ? <span className="badge badge-green">checked</span>
          : <span className="proc-row-draft" title="Not yet checked against the manual">draft</span>}
        {snagContext && <button className="row-btn" onClick={() => onUse(p)} disabled={busy}>Use</button>}
        <button
          className={`proc-pin${pinned ? ' on' : ''}`}
          aria-pressed={pinned}
          aria-label={pinned ? `Unpin ${p.title}` : `Pin ${p.title}`}
          title={pinned ? 'Unpin' : 'Pin to the top'}
          onClick={() => onTogglePin(p.id)}
        >{pinned ? '★' : '☆'}</button>
      </span>
    </li>
  )
}

export default function Procedures() {
  const { activeVehicle } = useVehicle()
  const location = useLocation()
  const navigate = useNavigate()
  const snagContext = location.state?.startForSnag || null
  const [procedures, setProcedures] = useState([])
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState(null)
  // The open procedure is a history entry, so Back (phone, browser or "← All procedures") returns to the list.
  const [view, setView] = useSubView('list')
  const selectedId = view.startsWith('p:') ? view.slice(2) : null
  const setSelectedId = useCallback(id => setView(id ? `p:${id}` : 'list'), [setView])
  const [plan, setPlan] = useState(null)
  const [importErrors, setImportErrors] = useState([])
  const [importSaved, setImportSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const fetchList = useCallback(async () => {
    if (!activeVehicle) return
    setLoading(true)
    const { data, error } = await listProcedures(activeVehicle.id)
    if (error) setListError(msg(error)); else { setProcedures(data); setListError(null) }
    setLoading(false)
  }, [activeVehicle])
  useEffect(() => { fetchList() }, [fetchList])

  // Search and open chapters are kept per car for this browser session, so they are still
  // there when you come back from a procedure, a run or another page.
  const [listState, setListState] = useState(readListState)
  const vehicleId = activeVehicle?.id
  const query = listState[vehicleId]?.query || ''
  const openKeys = useMemo(() => new Set(listState[vehicleId]?.open || []), [listState, vehicleId])
  const updateList = patch => setListState(prev => {
    const cur = prev[vehicleId] || { query: '', open: [] }
    const next = { ...prev, [vehicleId]: { ...cur, ...patch(cur) } }
    writeListState(next)
    return next
  })
  const setQuery = q => updateList(() => ({ query: q }))
  const [pinVersion, setPinVersion] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- pinVersion re-reads storage after a pin change
  const pins = useMemo(() => (vehicleId ? loadPins(vehicleId) : []), [vehicleId, pinVersion])

  const searching = query.trim().length > 0
  const shown = useMemo(() => procedures.filter(p => matchesQuery(p, query)), [procedures, query])
  const chapters = useMemo(() => groupByChapter(shown), [shown])
  const onTop = useMemo(() => (searching ? [] : pinnedOnTop(procedures, pins)), [procedures, pins, searching])
  const pinSet = useMemo(() => new Set(pins), [pins])

  const togglePin = id => {
    const next = pinSet.has(id) ? pins.filter(x => x !== id) : [...pins, id]
    savePins(vehicleId, next)
    setPinVersion(v => v + 1)
  }
  const toggleChapter = key => updateList(cur => ({
    open: cur.open.includes(key) ? cur.open.filter(k => k !== key) : [...cur.open, key],
  }))
  const allOpen = chapters.length > 0 && chapters.every(g => openKeys.has(g.key))
  const setAll = open => updateList(() => ({ open: open ? chapters.map(g => g.key) : [] }))

  const onFile = async e => {
    const fileInput = e.target
    const f = fileInput.files?.[0]
    fileInput.value = ''
    if (!f) return
    setImportErrors([]); setImportSaved(false); setPlan(null); setBusy(true)
    try {
      let file
      try { file = JSON.parse(await f.text()) } catch { setImportErrors(['That file is not valid JSON.']); return }
      const vehiclesRes = await listVehiclesWithVin()
      if (vehiclesRes.error) { setImportErrors([msg(vehiclesRes.error)]); return }
      const vin = normaliseVin(file?.vehicle?.vin)
      const vehicle = (vehiclesRes.data || []).find(v => normaliseVin(v.vin) === vin)
      const numbers = [...(file?.parts || []).map(p => p?.part_number), ...(file?.steps || []).flatMap(s => s?.part_numbers || [])]
        .filter(n => typeof n === 'string')
      const ipcRes = vehicle ? await loadIpcPartsForNumbers(vehicle.id, numbers) : { data: [], error: null }
      if (ipcRes.error) { setImportErrors([msg(ipcRes.error)]); return }
      const existingRes = typeof file?.external_key === 'string' ? await findByExternalKey(file.external_key.trim()) : { data: null, error: null }
      if (existingRes.error) { setImportErrors([msg(existingRes.error)]); return }
      const result = planImport({
        file,
        vehicles: vehiclesRes.data,
        ipcParts: ipcRes.data,
        existingProcedure: existingRes.data,
        existingSteps: existingRes.data?.procedure_steps || [],
      })
      if (!result.ok) setImportErrors(result.errors); else setPlan(result)
    } catch (err) {
      setImportErrors([msg(err)])
    } finally {
      setBusy(false)
    }
  }

  const confirmImport = async () => {
    setBusy(true)
    try {
      const { data, error } = await applyImport(plan)
      if (error) { setImportSaved(Boolean(data?.id)); setImportErrors([msg(error)]); return }
      setPlan(null)
      await fetchList()
      if (plan.vehicleId === activeVehicle?.id) setSelectedId(data.id)
      else setImportErrors(['Imported for another vehicle (matched by VIN) — switch vehicle to see it.'])
    } catch (err) {
      setImportErrors([msg(err)])
    } finally {
      setBusy(false)
    }
  }

  const startOnSnag = async proc => {
    setBusy(true); setListError(null)
    try {
      const { data: full, error } = await getProcedure(proc.id)
      if (error) { setListError(msg(error)); return }
      const { data, error: runError } = await startRun({
        procedure: full,
        steps: full.procedure_steps,
        snagId: snagContext.id,
        workOrderId: snagContext.workOrderId || null,
        vehicleId: snagContext.vehicleId || activeVehicle.id,
      })
      if (runError) { setListError(`Could not start the run (needs signal): ${msg(runError)}`); return }
      navigate(`/procedures/run/${data.id}`)
    } catch (err) {
      setListError(msg(err))
    } finally {
      setBusy(false)
    }
  }

  if (!activeVehicle) return (
    <div className="page">
      <div className="page-header"><h2>Procedures</h2></div>
      <div className="placeholder-card"><span>📘</span><p>Select a vehicle to view procedures</p></div>
    </div>
  )

  return (
    <div className="page">
      <div className="page-header proc-page-header">
        <div>
          <h2>Procedures</h2>
          <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}</p>
        </div>
        <label className="btn-primary proc-btn-inline proc-file-label">
          {busy && !plan ? 'Reading…' : 'Import procedure'}
          <input type="file" accept="application/json,.json" onChange={onFile} hidden disabled={busy} />
        </label>
      </div>

      {snagContext && (
        <div className="proc-snag-banner">
          Pick a procedure to use on snag: <strong>{snagContext.title}</strong>
          <button className="row-btn" onClick={() => navigate('/procedures', { replace: true, state: null })}>Cancel</button>
        </div>
      )}
      {listError && <div className="form-error">{listError}</div>}
      {importErrors.length > 0 && (
        <div className="form-error">
          <strong>{importSaved ? 'Import problem:' : 'Import stopped — nothing was saved:'}</strong>
          <ul className="proc-preview-list">{importErrors.map(e => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      {plan && <ImportPreview plan={plan} busy={busy} onCancel={() => setPlan(null)} onConfirm={confirmImport} />}

      {selectedId ? (
        <ProcedureDetail id={selectedId} snagContext={snagContext} onBack={() => setSelectedId(null)} onUse={startOnSnag} onChanged={fetchList} starting={busy} />
      ) : loading ? (
        <div className="placeholder-card"><p>Loading…</p></div>
      ) : procedures.length === 0 ? (
        <div className="placeholder-card"><span>📘</span><p>No procedures yet for this vehicle. Use “Import procedure” to add one from a procedure file.</p></div>
      ) : (
        <div className="proc-library">
          <div className="proc-toolbar">
            <input
              type="search"
              className="proc-search"
              placeholder="Search procedures, e.g. pads, 3.12, timing belt"
              aria-label="Search procedures"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            <span className="proc-toolbar-count">
              {searching ? `${shown.length} of ${procedures.length} match` : `${procedures.length} procedures · ${chapters.length} groups`}
            </span>
            {!searching && chapters.length > 1 && (
              <button className="row-btn" onClick={() => setAll(!allOpen)}>{allOpen ? 'Collapse all' : 'Expand all'}</button>
            )}
          </div>

          {onTop.length > 0 && (
            <section className="proc-group proc-group-pinned">
              <div className="proc-group-head proc-group-head-static">
                <span className="proc-group-name">In progress and pinned</span>
                <span className="proc-group-count">{onTop.length}</span>
              </div>
              <ul className="proc-rows">
                {onTop.map(p => (
                  <ProcedureRow key={p.id} p={p} pinned={pinSet.has(p.id)} onOpen={setSelectedId} onTogglePin={togglePin}
                    onUse={startOnSnag} busy={busy} snagContext={snagContext} />
                ))}
              </ul>
            </section>
          )}

          {searching && shown.length === 0 && (
            <div className="proc-empty">Nothing matches “{query.trim()}”. Try one word, or a section number like 3.12.</div>
          )}

          {chapters.map(g => {
            const open = searching || openKeys.has(g.key)
            const started = g.items.filter(p => p.openRunCount > 0).length
            const toVerify = g.items.filter(p => p.verifyCount > 0).length
            return (
              <section key={g.key} className="proc-group">
                <button className="proc-group-head" aria-expanded={open} onClick={() => toggleChapter(g.key)} disabled={searching}>
                  <span className={`proc-group-chev${open ? ' open' : ''}`} aria-hidden="true">›</span>
                  {g.manual && <span className="proc-group-manual">{g.manual}</span>}
                  <span className="proc-group-name">{g.label}</span>
                  <span className="proc-group-count">{g.items.length}</span>
                  <span className="proc-group-sum">
                    {started > 0 && <span className="proc-group-flag">{started} in progress</span>}
                    {toVerify > 0 && <span>{toVerify} with steps to verify</span>}
                  </span>
                </button>
                {open && (
                  <ul className="proc-rows">
                    {g.items.map(p => (
                      <ProcedureRow key={p.id} p={p} pinned={pinSet.has(p.id)} onOpen={setSelectedId} onTogglePin={togglePin}
                        onUse={startOnSnag} busy={busy} snagContext={snagContext} />
                    ))}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
