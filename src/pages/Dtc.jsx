import ScanSnagReview from '../components/ScanSnagReview'
import { scanSnagRecurrences, recurrencePatch, verifyObservation } from '../lib/scanSnagReview'
import {ScanReview} from '../components/Review'
import { useState, useEffect, useCallback, useMemo } from 'react'
import { useVehicle } from '../contexts/VehicleContext'
import { supabase } from '../lib/supabase'
import { localToday } from '../lib/dates'
import { useSubView } from '../lib/useSubView'
import { groupCodesByModule } from '../lib/dtcScans'
import { indexLibrary, lookupCode, sourceLabel } from '../lib/dtcLibrary'

const STATES = ['Pending', 'Stored', 'Permanent']
const STATE_BADGE = { Pending: 'badge-gold', Stored: 'badge-amber', Permanent: 'badge-red' }
const MODULES = ['Engine / ECM', 'Transmission / TCM', 'ABS', 'Airbag / SRS', 'Body / BCM', 'Climate', 'Immobiliser', 'Other']
const FILTERS = ['Active', 'Cleared', 'Returned', 'All', 'Scans']

const lifecycle = (d) => (d.returned ? 'Returned' : d.cleared ? 'Cleared' : 'Active')
const LIFE_BADGE = { Returned: 'badge-red', Cleared: 'badge-green', Active: 'badge-amber' }

const EMPTY_FORM = {
  code: '', description: '', module: '', scanner: '', code_state: 'Stored',
  odometer_km: '', freeze_frame: '', notes: '', snag_id: '', work_order_id: '', scan_id: '',
}
const EMPTY_SCAN = { scanned_at: '', scanner: '', report_url: '', report_text: '', odometer_km: '', notes: '' }

const scanLabel = (sc) => `${String(sc.scanned_at).slice(0, 10)}${sc.scanner ? ` · ${sc.scanner}` : ''}`
const isWebLink = url => /^https?:\/\//i.test(String(url || ''))

function DtcForm({ initial = EMPTY_FORM, onSave, onCancel, saving, snags, workOrders, lastOdometer, scans = [] }) {
  const [form, setForm] = useState({ ...EMPTY_FORM, logged_at: localToday(), ...initial })
  const set = (f, v) => setForm(p => ({ ...p, [f]: v }))
  return (
    <form onSubmit={e => { e.preventDefault(); onSave(form) }}>
      <div className="form-row-2">
        <div className="form-group"><label>Logged *</label><input type="date" value={form.logged_at} onChange={e => set('logged_at', e.target.value)} required /></div>
        <div className="form-group"><label>Odometer (km)</label><input type="number" value={form.odometer_km || ''} onChange={e => set('odometer_km', e.target.value)} placeholder={lastOdometer ? `Last: ${lastOdometer.toLocaleString()}` : 'optional'} /></div>
      </div>
      <div className="form-row-2">
        <div className="form-group"><label>Code *</label><input value={form.code} onChange={e => set('code', e.target.value.toUpperCase())} placeholder="e.g. P0171" required /></div>
        <div className="form-group">
          <label>Type</label>
          <select value={form.code_state || 'Stored'} onChange={e => set('code_state', e.target.value)}>{STATES.map(s => <option key={s}>{s}</option>)}</select>
        </div>
      </div>
      <div className="form-group"><label>Description</label><input value={form.description || ''} onChange={e => set('description', e.target.value)} placeholder="e.g. System too lean (bank 1)" /></div>
      <div className="form-row-2">
        <div className="form-group">
          <label>Module</label>
          <select value={form.module || ''} onChange={e => set('module', e.target.value)}><option value="">—</option>{[...MODULES, ...(form.module && !MODULES.includes(form.module) ? [form.module] : [])].map(m => <option key={m}>{m}</option>)}</select>
        </div>
        <div className="form-group"><label>Scanner used</label><input value={form.scanner || ''} onChange={e => set('scanner', e.target.value)} placeholder="e.g. VCDS, ELM327" /></div>
      </div>
      <div className="form-group"><label>Freeze-frame</label><textarea value={form.freeze_frame || ''} onChange={e => set('freeze_frame', e.target.value)} placeholder="RPM, load, coolant temp, fuel trims at the time…" rows={2} style={{ resize: 'vertical' }} /></div>
      <div className="form-row-2">
        <div className="form-group">
          <label>Linked snag</label>
          <select value={form.snag_id || ''} onChange={e => set('snag_id', e.target.value)}>
            <option value="">—</option>
            {snags.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label>Linked work order</label>
          <select value={form.work_order_id || ''} onChange={e => set('work_order_id', e.target.value)}>
            <option value="">—</option>
            {workOrders.map(w => <option key={w.id} value={w.id}>{w.title}</option>)}
          </select>
        </div>
      </div>
      {scans.length > 0 && (
        <div className="form-group">
          <label>Part of scan</label>
          <select value={form.scan_id || ''} onChange={e => set('scan_id', e.target.value)}>
            <option value="">—</option>
            {scans.map(sc => <option key={sc.id} value={sc.id}>{scanLabel(sc)}</option>)}
          </select>
        </div>
      )}
      <div className="form-group"><label>Notes</label><textarea value={form.notes || ''} onChange={e => set('notes', e.target.value)} rows={2} style={{ resize: 'vertical' }} /></div>
      <div className="form-actions">
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="btn-primary" style={{ width: 'auto', padding: '10px 28px' }} disabled={saving}>{saving ? 'Saving...' : 'Save Code'}</button>
      </div>
    </form>
  )
}

function ScanForm({ initial = EMPTY_SCAN, onSave, onCancel, saving }) {
  const [form, setForm] = useState({ ...EMPTY_SCAN, ...initial })
  const set = (f, v) => setForm(p => ({ ...p, [f]: v }))
  return (
    <form onSubmit={e => { e.preventDefault(); onSave(form) }}>
      <div className="form-row-2">
        <div className="form-group"><label>Scanned *</label><input type="datetime-local" value={form.scanned_at} onChange={e => set('scanned_at', e.target.value)} required /></div>
        <div className="form-group"><label>Odometer (km)</label><input type="number" value={form.odometer_km || ''} onChange={e => set('odometer_km', e.target.value)} placeholder="optional" /></div>
      </div>
      <div className="form-group"><label>Scanner</label><input value={form.scanner || ''} onChange={e => set('scanner', e.target.value)} placeholder="e.g. ThinkCar TC0055620786" /></div>
      <div className="form-group"><label>Link to the original report</label><input type="url" value={form.report_url || ''} onChange={e => set('report_url', e.target.value)} placeholder="https://reportview.thinkcar.com/…" /></div>
      <div className="form-group"><label>Saved copy of the report</label><textarea value={form.report_text || ''} onChange={e => set('report_text', e.target.value)} rows={8} placeholder="Paste the report text, so it stays readable if the link stops working" style={{ resize: 'vertical', fontFamily: 'var(--font-mono, monospace)' }} /></div>
      <div className="form-group"><label>Notes</label><textarea value={form.notes || ''} onChange={e => set('notes', e.target.value)} rows={2} style={{ resize: 'vertical' }} /></div>
      <div className="form-actions">
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="btn-primary" style={{ width: 'auto', padding: '10px 28px' }} disabled={saving}>{saving ? 'Saving...' : 'Save scan'}</button>
      </div>
    </form>
  )
}

// Reference meaning for a logged code, from the dtc_library table.
function CodeMeaning({ hit }) {
  if (!hit) return null
  const first = hit.entries[0]
  return (
    <details className="dtc-meaning">
      <summary>
        <span className="dtc-meaning-tag">{first.source?.startsWith('VW') ? 'VW' : 'Ref'}</span>
        {first.meaning}
        {hit.entries.length > 1 && <span className="dtc-meaning-more"> +{hit.entries.length - 1}</span>}
        {!hit.sameModule && <span className="dtc-meaning-more"> (from {first.system} table)</span>}
      </summary>
      {hit.entries.map(e => (
        <div key={e.id} className="dtc-meaning-body">
          {hit.entries.length > 1 && <div className="dtc-meaning-variant">{e.meaning}</div>}
          {e.causes && <><div className="dtc-meaning-label">Possible causes</div><p>{e.causes}</p></>}
          {e.fix && <><div className="dtc-meaning-label">Fix</div><p>{e.fix}</p></>}
          <div className="dtc-meaning-src">{sourceLabel(e)}</div>
        </div>
      ))}
    </details>
  )
}

function ScanCard({ scan, codes, open, onToggle, onEdit, onAddCode, meaning }) {
  const [showCopy, setShowCopy] = useState(false)
  const groups = groupCodesByModule(codes)
  return (
    <article className="job-card dtc-scan">
      <span className="stamp stamp-low">{codes.length}<br />codes</span>
      <div className="job-card-body">
        <button type="button" className="kf-head" onClick={onToggle} aria-expanded={open}>
          <h4 className="job-card-title">{String(scan.scanned_at).slice(0, 10)} <span className="dtc-scan-time">{new Date(scan.scanned_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></h4>
          <span className="job-card-meta">{groups.length} modules with faults</span>
        </button>
        <div className="job-card-meta">{[scan.scanner, scan.odometer_km ? `${Number(scan.odometer_km).toLocaleString()} km` : null].filter(Boolean).join(' · ')}</div>
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          {isWebLink(scan.report_url) && <a className="row-btn" href={scan.report_url} target="_blank" rel="noopener noreferrer">Open original report ↗</a>}
          {scan.report_text && <button className="row-btn" onClick={() => setShowCopy(v => !v)} aria-expanded={showCopy}>{showCopy ? 'Hide saved copy' : 'Saved copy'}</button>}
          <button className="row-btn" onClick={onAddCode}>+ Code</button>
          <button className="row-btn" onClick={onEdit}>Edit</button>
        </div>
        {showCopy && <pre className="dtc-report-copy">{scan.report_text}</pre>}
        {open && (
          <div className="dtc-scan-modules">
            {groups.map(g => (
              <section key={g.module}>
                <h5>{g.module}</h5>
                <ul>
                  {g.codes.map(c => (
                    <li key={c.id}><span className="mono">{c.code}</span> {c.description}{c.cleared ? <span className="badge badge-green" style={{ marginLeft: 6 }}>Cleared</span> : null}<CodeMeaning hit={meaning(c)} /></li>
                  ))}
                </ul>
              </section>
            ))}
            {scan.notes && <p className="job-card-meta">{scan.notes}</p>}
          </div>
        )}
      </div>
    </article>
  )
}

export default function Dtc() {
  const { activeVehicle } = useVehicle()
  const [codes, setCodes] = useState([])
  const [scans, setScans] = useState([])
  const [library, setLibrary] = useState([])
  const [openScans, setOpenScans] = useState(() => new Set())
  const [scanPreset, setScanPreset] = useState(null)
  const [snags, setSnags] = useState([])
  const [workOrders, setWorkOrders] = useState([])
  const [currentOdo, setCurrentOdo] = useState(0)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useSubView('list')
  const [selected, setSelected] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [listError, setListError] = useState(null) // list-view actions (delete / mark done)
  const [filter, setFilter] = useState('Active')
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [scanReviewRead, setScanReviewRead] = useState(null)
  const [scanReviewNotice, setScanReviewNotice] = useState(null)

  const fetchData = useCallback(async () => {
    if (!activeVehicle) return
    setLoading(true)
    const [{ data: d, error: codeError }, { data: sn, error: snagError }, { data: wo }, { data: f }, { data: s }, { data: sc, error: scanError }, { data: lib }] = await Promise.all([
      supabase.from('dtc_codes').select('*').eq('vehicle_id', activeVehicle.id).order('logged_at', { ascending: false }).order('created_at'),
      supabase.from('snags').select('id,title,vehicle_id,status,resolved_at,resolution_note').eq('vehicle_id', activeVehicle.id).order('reported_at', { ascending: false }),
      supabase.from('work_orders').select('id, title').eq('vehicle_id', activeVehicle.id).order('opened_at', { ascending: false }),
      supabase.from('fuel_logs').select('odometer_km').eq('vehicle_id', activeVehicle.id).order('odometer_km', { ascending: false }).limit(1),
      supabase.from('service_logs').select('odometer_km').eq('vehicle_id', activeVehicle.id).order('odometer_km', { ascending: false }).limit(1),
      supabase.from('dtc_scans').select('*').eq('vehicle_id', activeVehicle.id).order('scanned_at', { ascending: false }),
      supabase.from('dtc_library').select('id, code, alt_code, system, meaning, causes, fix, source, source_model'),
    ])
    setScanReviewRead({ vehicleId: activeVehicle.id, failed: Boolean(codeError || snagError || scanError) })
    setCodes(d || []); setSnags(sn || []); setWorkOrders(wo || []); setScans(sc || []); setLibrary(lib || [])
    setCurrentOdo(Math.max(Number(f?.[0]?.odometer_km || 0), Number(s?.[0]?.odometer_km || 0)))
    setLoading(false)
  }, [activeVehicle])

  useEffect(() => { fetchData() }, [fetchData])

  const scanReviewCurrent = !!activeVehicle && scanReviewRead?.vehicleId === activeVehicle.id
  const recurring = useMemo(() =>
    scanReviewCurrent && !scanReviewRead.failed ? scanSnagRecurrences(activeVehicle.id, snags, scans, codes) : [],
  [scanReviewCurrent, scanReviewRead, activeVehicle, snags, scans, codes])

  const reopenSnag = async row => {
    const vehicleId = activeVehicle?.id
    if (!vehicleId || row.snag.vehicle_id !== vehicleId || !recurring.includes(row)) return false
    setListError(null)
    setScanReviewNotice(null)
    const [observation, scan] = await Promise.all([
      supabase.from('dtc_codes').select('id,vehicle_id,scan_id,snag_id,code,module,cleared,returned')
        .eq('vehicle_id', vehicleId).eq('id', row.observation.id).maybeSingle(),
      supabase.from('dtc_scans').select('id,vehicle_id,scanned_at')
        .eq('vehicle_id', vehicleId).eq('id', row.scan.id).maybeSingle(),
    ])
    if (observation.error || scan.error || !verifyObservation(row, observation.data, scan.data)) {
      setListError('The scan evidence changed or could not be checked. No snag was reopened.')
      return false
    }
    // Compare-and-set to avoid replacing a more recent snag decision or resolution note.
    let request = supabase.from('snags').update(recurrencePatch(row))
      .eq('id', row.snag.id).eq('vehicle_id', vehicleId).eq('status', 'Resolved').eq('resolved_at', row.snag.resolved_at)
    request = row.snag.resolution_note == null
      ? request.is('resolution_note', null)
      : request.eq('resolution_note', row.snag.resolution_note)
    const { data, error: reopenError } = await request.select('id').maybeSingle()
    if (reopenError || !data) {
      setListError('Could not reopen the snag. Refresh the records and review again.')
      return false
    }
    setScanReviewNotice({ vehicleId, title: row.snag.title })
    await fetchData()
    return true
  }

  const libIndex = useMemo(() => indexLibrary(library), [library])
  const meaning = useCallback((c) => lookupCode(libIndex, c.code, c.module), [libIndex])

  const clean = (form) => {
    const out = { ...form }
    Object.keys(out).forEach(k => { if (out[k] === '') out[k] = null })
    out.vehicle_id = activeVehicle.id
    return out
  }

  const handleAdd = async (form) => {
    setSaving(true); setError(null)
    const { error: e } = await supabase.from('dtc_codes').insert([clean(form)])
    if (e) { setError(e.message); setSaving(false); return }
    await fetchData(); setSaving(false); setView('list')
  }
  const handleEdit = async (form) => {
    setSaving(true); setError(null)
    const { error: e } = await supabase.from('dtc_codes').update(clean(form)).eq('id', selected.id)
    if (e) { setError(e.message); setSaving(false); return }
    await fetchData(); setSaving(false); setView('list')
  }
  const handleDelete = async (id) => {
    setListError(null)
    const { error: e } = await supabase.from('dtc_codes').delete().eq('id', id)
    setDeleteConfirm(null)
    if (e) setListError('Could not delete code: ' + e.message)
    await fetchData()
  }

  const today = localToday
  const markCleared = async (d) => {
    setListError(null)
    const { error: e } = await supabase.from('dtc_codes').update({ cleared: true, cleared_at: d.cleared_at || today() }).eq('id', d.id)
    if (e) setListError('Could not mark cleared: ' + e.message)
    await fetchData()
  }
  const markReturned = async (d) => {
    setListError(null)
    const { error: e } = await supabase.from('dtc_codes').update({ returned: true, returned_at: today(), returned_odometer: currentOdo || null }).eq('id', d.id)
    if (e) setListError('Could not mark returned: ' + e.message)
    await fetchData()
  }

  const saveScan = async (form) => {
    setSaving(true); setError(null)
    const row = { ...form }
    Object.keys(row).forEach(k => { if (row[k] === '') row[k] = null })
    row.vehicle_id = activeVehicle.id
    row.scanned_at = form.scanned_at ? new Date(form.scanned_at).toISOString() : null
    delete row.id; delete row.user_id; delete row.created_at
    const { error: e } = view === 'edit-scan'
      ? await supabase.from('dtc_scans').update(row).eq('id', selected.id)
      : await supabase.from('dtc_scans').insert([row])
    if (e) { setError(e.message); setSaving(false); return }
    await fetchData(); setSaving(false); setSelected(null); setView('list')
  }
  const codesByScan = {}
  for (const c of codes) if (c.scan_id) (codesByScan[c.scan_id] ||= []).push(c)
  const toLocalInput = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    const pad = n => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  }

  const activeCount = codes.filter(d => lifecycle(d) === 'Active').length
  const returnedCount = codes.filter(d => d.returned).length

  if (!activeVehicle) return (
    <div className="page"><div className="page-header"><h2>DTC Log</h2></div>
      <div className="placeholder-card"><span>🩺</span><p>Select a vehicle to view codes</p></div></div>
  )

  if (view === 'add-scan' || (view === 'edit-scan' && selected)) return (
    <div className="page">
      <div className="page-header"><h2>{view === 'edit-scan' ? 'Edit' : 'Add'} scan</h2>
        <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}</p></div>
      {error && <div className="form-error">{error}</div>}
      <ScanForm initial={view === 'edit-scan' ? { ...selected, scanned_at: toLocalInput(selected.scanned_at) } : EMPTY_SCAN}
        onSave={saveScan} onCancel={() => { setSelected(null); setView('list') }} saving={saving} />
    </div>
  )

  if (view === 'add' || (view === 'edit' && selected)) return (
    <div className="page">
      <div className="page-header"><h2>{view === 'edit' ? 'Edit' : 'Log'} DTC</h2>
        <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}</p></div>
      {error && <div className="form-error">{error}</div>}
      <DtcForm
        initial={view === 'edit' ? { ...selected, logged_at: selected.logged_at?.split('T')[0] || selected.logged_at, snag_id: selected.snag_id || '', work_order_id: selected.work_order_id || '', scan_id: selected.scan_id || '' } : { ...EMPTY_FORM, ...(scanPreset || {}) }}
        scans={scans}
        onSave={view === 'edit' ? handleEdit : handleAdd}
        onCancel={() => { setSelected(null); setScanPreset(null); setView('list') }}
        saving={saving} snags={snags} workOrders={workOrders} lastOdometer={currentOdo || null} />
    </div>
  )

  const shown = codes.filter(d => filter === 'All' || filter === 'Scans' ? true : filter === 'Returned' ? d.returned : lifecycle(d) === filter)

  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div><h2>DTC Log</h2><p className="page-sub">{activeVehicle.name} · diagnostic trouble codes</p></div>
        <div className="row-actions" style={{ gap: 8 }}>
          <button className="btn-secondary" style={{ width: 'auto', padding: '10px 18px' }} onClick={() => setView('add-scan')}>+ Add scan</button>
          <button className="btn-primary" style={{ width: 'auto', padding: '10px 24px' }} onClick={() => { setScanPreset(null); setView('add') }}>+ Log Code</button>
        </div>
      </div>
      {listError && <div className="form-error">{listError}</div>}

      {codes.length > 0 && (
        <div className="fuel-stats-grid">
          <div className="card"><div className="card-label">Uncleared records</div><div className="card-value" style={{ color: activeCount ? 'var(--warning-strong)' : undefined }}>{activeCount}</div><div className="card-sub">across all scans</div></div>
          <div className="card"><div className="card-label">Returned</div><div className="card-value" style={{ color: returnedCount ? 'var(--danger-strong)' : undefined }}>{returnedCount}</div><div className="card-sub">came back after clearing</div></div>
          <div className="card"><div className="card-label">Total</div><div className="card-value">{codes.length}</div><div className="card-sub">all codes</div></div>
        </div>
      )}

      <div className="row-actions" style={{ margin: '16px 0', flexWrap: 'wrap' }}>
        {FILTERS.map(f => <button key={f} className={`row-btn ${filter === f ? 'vehicle-tab-active' : ''}`} onClick={() => setFilter(f)}>{f}</button>)}
      </div>

      <ScanReview scans={scans} codes={codes}/>
      {scanReviewNotice?.vehicleId===activeVehicle.id && <p role="status">Reopened: {scanReviewNotice.title}</p>}
      {!loading && scanReviewCurrent && <ScanSnagReview key={activeVehicle.id} rows={recurring} onReopen={reopenSnag} failed={scanReviewRead.failed} />}
      {filter === 'Scans' ? (
        loading ? <div className="placeholder-card"><p>Loading...</p></div>
          : scans.length === 0 ? <div className="placeholder-card"><span>🩺</span><p>No scans yet. Add one to keep the report with its codes.</p></div>
            : <div className="snag-board dtc-scan-list">
                {scans.map(sc => (
                  <ScanCard key={sc.id} scan={sc} codes={codesByScan[sc.id] || []}
                    open={openScans.has(sc.id)}
                    onToggle={() => setOpenScans(prev => { const n = new Set(prev); if (n.has(sc.id)) n.delete(sc.id); else n.add(sc.id); return n })}
                    onEdit={() => { setSelected(sc); setView('edit-scan') }}
                    onAddCode={() => { setScanPreset({ scan_id: sc.id, logged_at: String(sc.scanned_at).slice(0, 10), scanner: sc.scanner || '' }); setView('add') }}
                    meaning={meaning} />
                ))}
              </div>
      ) : loading ? <div className="placeholder-card"><p>Loading...</p></div>
        : shown.length === 0 ? <div className="placeholder-card"><span>🩺</span><p>No {filter !== 'All' ? filter.toLowerCase() + ' ' : ''}codes</p></div>
          : (
            <div className="table-wrapper">
              <table className="data-table">
                <thead><tr><th>Logged</th><th>Code</th><th>Type</th><th>Status</th><th>Odometer</th><th></th></tr></thead>
                <tbody>
                  {shown.map(d => {
                    const life = lifecycle(d)
                    return (
                      <tr key={d.id}>
                        <td className="mono">{d.logged_at}</td>
                        <td className="primary">
                          <span className="mono">{d.code}</span> {d.returned && <span title="Returned after clearing" style={{ color: 'var(--warning-strong)' }}>↻</span>}
                          {d.description && <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>{d.description}</div>}
                          {d.module && <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>{d.module}</div>}
                          <CodeMeaning hit={meaning(d)} />
                        </td>
                        <td><span className={`badge ${STATE_BADGE[d.code_state] || 'badge'}`}>{d.code_state}</span></td>
                        <td><span className={`badge ${LIFE_BADGE[life]}`}>{life}</span></td>
                        <td className="mono">{d.odometer_km ? Number(d.odometer_km).toLocaleString() : '—'}</td>
                        <td>
                          <div className="row-actions">
                            {!d.cleared && <button className="row-btn" onClick={() => markCleared(d)}>Cleared</button>}
                            {d.cleared && !d.returned && <button className="row-btn" onClick={() => markReturned(d)}>Returned</button>}
                            <button className="row-btn" onClick={() => { setSelected(d); setView('edit') }}>Edit</button>
                            {deleteConfirm === d.id ? (
                              <>
                                <button className="row-btn row-btn-danger" onClick={() => handleDelete(d.id)}>Confirm</button>
                                <button className="row-btn" onClick={() => setDeleteConfirm(null)}>Cancel</button>
                              </>
                            ) : <button className="row-btn row-btn-danger" onClick={() => setDeleteConfirm(d.id)}>Delete</button>}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
    </div>
  )
}
