import { useState, useEffect, useCallback, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { supabase } from '../lib/supabase'
import { fetchAllRows } from '../lib/supabase/fetchAllRows'
import { useSubView } from '../lib/useSubView'
import RefText from '../components/RefText'
import { useRefIndex } from '../lib/useRefIndex'
import {
  CONFIDENCE, CONFIDENCE_BADGE, STATUSES, STATUS_STAMP, SYSTEMS,
  formatSources, groupBySystem, isWebLink, lines, matchesFaultQuery, parsePartNumbers, parseSources,
} from '../lib/knownFaults/model'

const FILTERS = ['Open', ...STATUSES, 'All']
const EMPTY_FORM = {
  title: '', system: '', symptoms: '', causes: '', fix: '', part_numbers: '', cost_note: '', reports: '',
  confidence: 'Low', status: 'Watch', review_status: 'draft', sources: '', snag_id: '', procedure_ids: [], notes: '',
}

function toForm(f) {
  return {
    ...EMPTY_FORM,
    ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v ?? ''])),
    part_numbers: (f.part_numbers || []).join(', '),
    sources: formatSources(f.sources),
    procedure_ids: f.procedure_ids || [],
    snag_id: f.snag_id || '',
  }
}

function ProcedurePicker({ value, onChange, procedures }) {
  const [q, setQ] = useState('')
  const byId = useMemo(() => new Map(procedures.map(p => [p.id, p])), [procedures])
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (t.length < 2) return []
    return procedures.filter(p => !value.includes(p.id) && p.title.toLowerCase().includes(t)).slice(0, 8)
  }, [q, procedures, value])
  return (
    <div>
      {value.length > 0 && (
        <div className="kf-chips">
          {value.map(id => (
            <span key={id} className="kf-chip">
              {byId.get(id)?.title || 'Procedure'}
              <button type="button" aria-label="Remove procedure" onClick={() => onChange(value.filter(x => x !== id))}>×</button>
            </span>
          ))}
        </div>
      )}
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search procedures to link, e.g. strut" />
      {hits.length > 0 && (
        <ul className="kf-picker">
          {hits.map(p => (
            <li key={p.id}><button type="button" onClick={() => { onChange([...value, p.id]); setQ('') }}>{p.title}</button></li>
          ))}
        </ul>
      )}
    </div>
  )
}

function FaultForm({ initial, onSave, onCancel, saving, snags, procedures }) {
  const [form, setForm] = useState(initial)
  const set = (f, v) => setForm(p => ({ ...p, [f]: v }))
  const area = (field, rows, placeholder) => (
    <textarea value={form[field] || ''} onChange={e => set(field, e.target.value)} rows={rows} placeholder={placeholder} style={{ resize: 'vertical' }} />
  )
  return (
    <form onSubmit={e => { e.preventDefault(); onSave(form) }}>
      <div className="form-group"><label>Fault *</label><input value={form.title} onChange={e => set('title', e.target.value)} required placeholder="e.g. EPC light and limp mode" /></div>
      <div className="form-row-2">
        <div className="form-group">
          <label>System</label>
          <select value={form.system || ''} onChange={e => set('system', e.target.value)}><option value="">—</option>{SYSTEMS.map(s => <option key={s}>{s}</option>)}</select>
        </div>
        <div className="form-group">
          <label>On this car</label>
          <select value={form.status} onChange={e => set('status', e.target.value)}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select>
        </div>
      </div>
      <div className="form-row-2">
        <div className="form-group">
          <label>How sure owners are</label>
          <select value={form.confidence} onChange={e => set('confidence', e.target.value)}>{CONFIDENCE.map(s => <option key={s}>{s}</option>)}</select>
        </div>
        <div className="form-group"><label>How common</label><input value={form.reports || ''} onChange={e => set('reports', e.target.value)} placeholder="e.g. 6 threads, 2 same-spec cars" /></div>
      </div>
      <div className="form-group"><label>Symptoms</label>{area('symptoms', 2, 'What the driver notices')}</div>
      <div className="form-group"><label>Likely causes, most likely first</label>{area('causes', 4, 'One per line')}</div>
      <div className="form-group"><label>Fix that worked</label>{area('fix', 3, 'Tests and the repair owners report')}</div>
      <div className="form-row-2">
        <div className="form-group"><label>Part numbers</label><input value={form.part_numbers} onChange={e => set('part_numbers', e.target.value)} placeholder="Comma separated" /></div>
        <div className="form-group"><label>Cost</label><input value={form.cost_note || ''} onChange={e => set('cost_note', e.target.value)} placeholder="e.g. part ~£25 + shipping" /></div>
      </div>
      <div className="form-row-2">
        <div className="form-group">
          <label>Linked snag</label>
          <select value={form.snag_id || ''} onChange={e => set('snag_id', e.target.value)}>
            <option value="">—</option>
            {snags.map(s => <option key={s.id} value={s.id}>{s.title}{s.status && !['Open', 'In Progress'].includes(s.status) ? ` (${s.status})` : ''}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label>Review</label>
          <select value={form.review_status} onChange={e => set('review_status', e.target.value)}><option value="draft">Draft</option><option value="checked">Checked</option></select>
        </div>
      </div>
      <div className="form-group"><label>Procedures</label><ProcedurePicker value={form.procedure_ids} onChange={v => set('procedure_ids', v)} procedures={procedures} /></div>
      <div className="form-group"><label>Sources</label>{area('sources', 3, 'One per line: label | https://…')}</div>
      <div className="form-group"><label>Notes</label>{area('notes', 2, '')}</div>
      <div className="form-actions">
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="btn-primary" style={{ width: 'auto', padding: '10px 28px' }} disabled={saving}>{saving ? 'Saving...' : 'Save fault'}</button>
      </div>
    </form>
  )
}

function FaultCard({ f, open, onToggle, snag, procTitles, onEdit, onDelete, deleteConfirm, setDeleteConfirm, onStatus, refIndex }) {
  const navigate = useNavigate()
  const causes = lines(f.causes)
  return (
    <article id={`fault-${f.id}`} className={`job-card kf-card${f.status === 'Ruled out' ? ' snag-card-closed' : ''}`}>
      <span className={`stamp ${STATUS_STAMP[f.status] || 'stamp-low'}`}>{f.status}</span>
      <div className="job-card-body">
        <button type="button" className="kf-head" onClick={onToggle} aria-expanded={open}>
          <h4 className="job-card-title">{f.title}</h4>
          <span className="kf-badges">
            <span className={`badge ${CONFIDENCE_BADGE[f.confidence] || 'badge'}`} title="How sure the owners' reports are">{f.confidence}</span>
            {f.review_status === 'draft' && <span className="badge" title="Not yet checked by you">Draft</span>}
          </span>
        </button>
        <div className="job-card-meta">
          {[f.reports, snag ? `snag: ${snag.title}` : null].filter(Boolean).join(' · ') || (f.symptoms ? f.symptoms.split('\n')[0] : '')}
        </div>
        {open && (
          <div className="kf-detail">
            {f.symptoms && <section><h5>Symptoms</h5><RefText as="p" text={f.symptoms} index={refIndex} from={f.title} /></section>}
            {causes.length > 0 && <section><h5>Likely causes</h5><ol>{causes.map((c, i) => <li key={i}><RefText text={c} index={refIndex} from={f.title} /></li>)}</ol></section>}
            {f.fix && <section><h5>Fix that worked</h5><RefText as="p" text={f.fix} index={refIndex} from={f.title} /></section>}
            {(f.part_numbers?.length > 0 || f.cost_note) && (
              <section className="kf-row">
                {f.part_numbers?.length > 0 && <div><h5>Part numbers</h5><p className="mono">{f.part_numbers.join(', ')}</p></div>}
                {f.cost_note && <div><h5>Cost</h5><p>{f.cost_note}</p></div>}
              </section>
            )}
            {f.notes && <section><h5>Notes</h5><RefText as="p" text={f.notes} index={refIndex} from={f.title} /></section>}
            {(f.sources || []).length > 0 && (
              <section><h5>Sources</h5>
                <ul className="kf-sources">
                  {f.sources.map((s, i) => <li key={i}>{isWebLink(s.url) ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.label || s.url}</a> : (s.label || s.url)}</li>)}
                </ul>
              </section>
            )}
          </div>
        )}
        {(f.procedure_ids || []).length > 0 && (
          <div className="row-actions kf-procs" style={{ flexWrap: 'wrap' }}>
            {f.procedure_ids.map(id => (
              <button key={id} className="row-btn" title={procTitles.get(id) || 'Procedure'} onClick={() => navigate('/procedures', { state: { viewStack: [`p:${id}`] } })}>
                📘 {procTitles.get(id) || 'Procedure'}
              </button>
            ))}
          </div>
        )}
        {open && <div className="row-actions snag-actions">
          {snag && <button className="row-btn" onClick={() => navigate('/snags')}>→ Snag</button>}
          {f.status !== 'Confirmed' && <button className="row-btn" onClick={() => onStatus(f, 'Confirmed')}>Confirmed</button>}
          {f.status !== 'Ruled out' && <button className="row-btn" onClick={() => onStatus(f, 'Ruled out')}>Ruled out</button>}
          <button className="row-btn" onClick={onEdit}>Edit</button>
          {deleteConfirm === f.id ? (
            <>
              <button className="row-btn row-btn-danger" onClick={() => onDelete(f.id)}>Confirm</button>
              <button className="row-btn" onClick={() => setDeleteConfirm(null)}>Cancel</button>
            </>
          ) : <button className="row-btn row-btn-danger" onClick={() => setDeleteConfirm(f.id)}>Delete</button>}
        </div>}
      </div>
    </article>
  )
}

export default function KnownFaults() {
  const { activeVehicle } = useVehicle()
  const refIndex = useRefIndex(activeVehicle?.id)
  const location = useLocation()
  const [faults, setFaults] = useState([])
  const [snags, setSnags] = useState([])
  const [procTitles, setProcTitles] = useState(new Map())
  const [allProcedures, setAllProcedures] = useState([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useSubView('list')
  const [selected, setSelected] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [listError, setListError] = useState(null)
  const [filter, setFilter] = useState('Open')
  const [query, setQuery] = useState('')
  const [openIds, setOpenIds] = useState(() => new Set(location.state?.openFault ? [location.state.openFault] : []))
  const [deleteConfirm, setDeleteConfirm] = useState(null)

  const fetchData = useCallback(async () => {
    if (!activeVehicle) return
    setLoading(true)
    const [{ data: kf, error: e1 }, { data: sn }] = await Promise.all([
      supabase.from('known_faults').select('*').eq('vehicle_id', activeVehicle.id).order('title'),
      supabase.from('snags').select('id, title, status').eq('vehicle_id', activeVehicle.id).order('reported_at', { ascending: false }),
    ])
    if (e1) setListError('Could not load known faults: ' + e1.message)
    else setListError(null)
    const rows = kf || []
    setFaults(rows); setSnags(sn || [])
    const ids = [...new Set(rows.flatMap(f => f.procedure_ids || []))]
    if (ids.length) {
      const { data: procs } = await supabase.from('procedures').select('id, title').in('id', ids)
      setProcTitles(new Map((procs || []).map(p => [p.id, p.title])))
    } else setProcTitles(new Map())
    setLoading(false)
  }, [activeVehicle])
  useEffect(() => { fetchData() }, [fetchData])

  // Full procedure list only when a form is open (a manual can hold 1,000+).
  const editing = view === 'add' || view === 'edit'
  useEffect(() => {
    if (!editing || !activeVehicle) return
    let cancelled = false
    fetchAllRows(() => supabase.from('procedures').select('id, title').eq('vehicle_id', activeVehicle.id).order('title').order('id'))
      .then(({ data }) => { if (!cancelled) setAllProcedures(data || []) })
    return () => { cancelled = true }
  }, [editing, activeVehicle])

  useEffect(() => {
    const id = location.state?.openFault
    if (!id || loading) return
    document.getElementById(`fault-${id}`)?.scrollIntoView({ block: 'center' })
  }, [location.state, loading])

  const clean = (form) => {
    const out = { ...form }
    Object.keys(out).forEach(k => { if (out[k] === '') out[k] = null })
    out.part_numbers = parsePartNumbers(form.part_numbers)
    out.sources = parseSources(form.sources)
    out.procedure_ids = form.procedure_ids || []
    out.confidence = form.confidence || 'Low'
    out.status = form.status || 'Watch'
    out.review_status = form.review_status || 'draft'
    out.vehicle_id = activeVehicle.id
    out.updated_at = new Date().toISOString()
    delete out.id; delete out.user_id; delete out.created_at
    return out
  }

  const save = async (form) => {
    setSaving(true); setError(null)
    const q = view === 'edit'
      ? supabase.from('known_faults').update(clean(form)).eq('id', selected.id)
      : supabase.from('known_faults').insert([clean(form)])
    const { error: e } = await q
    if (e) { setError(e.message); setSaving(false); return }
    await fetchData(); setSaving(false); setSelected(null); setView('list')
  }
  const handleDelete = async (id) => {
    setListError(null)
    const { error: e } = await supabase.from('known_faults').delete().eq('id', id)
    setDeleteConfirm(null)
    if (e) setListError('Could not delete fault: ' + e.message)
    await fetchData()
  }
  const setStatus = async (f, status) => {
    setListError(null)
    const { error: e } = await supabase.from('known_faults').update({ status, updated_at: new Date().toISOString() }).eq('id', f.id)
    if (e) setListError('Could not update fault: ' + e.message)
    await fetchData()
  }

  const snagById = useMemo(() => new Map(snags.map(s => [s.id, s])), [snags])
  const shown = useMemo(() => faults.filter(f =>
    (filter === 'All' || (filter === 'Open' ? f.status !== 'Ruled out' : f.status === filter)) && matchesFaultQuery(f, query)), [faults, filter, query])
  const groups = useMemo(() => groupBySystem(shown), [shown])
  const counts = useMemo(() => ({
    suspected: faults.filter(f => f.status === 'Suspected' || f.status === 'Confirmed').length,
    linked: faults.filter(f => f.snag_id).length,
    draft: faults.filter(f => f.review_status === 'draft').length,
  }), [faults])

  if (!activeVehicle) return (
    <div className="page"><div className="page-header"><h2>Known faults</h2></div>
      <div className="placeholder-card"><p>Select a vehicle to view known faults</p></div></div>
  )

  if (view === 'add' || (view === 'edit' && selected)) return (
    <div className="page">
      <div className="page-header"><h2>{view === 'edit' ? 'Edit' : 'Add'} known fault</h2>
        <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}</p></div>
      {error && <div className="form-error">{error}</div>}
      <FaultForm
        initial={view === 'edit' ? toForm(selected) : EMPTY_FORM}
        onSave={save}
        onCancel={() => { setSelected(null); setView('list') }}
        saving={saving} snags={snags} procedures={allProcedures} />
    </div>
  )

  const toggle = id => setOpenIds(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div><h2>Known faults</h2><p className="page-sub">{activeVehicle.name} · what other owners of this model report</p></div>
        <button className="btn-primary" style={{ width: 'auto', padding: '10px 24px' }} onClick={() => setView('add')}>+ Add fault</button>
      </div>
      {listError && <div className="form-error">{listError}</div>}

      {faults.length > 0 && (
        <div className="snag-board-heading">
          <h3>{faults.length} faults</h3><span aria-hidden="true" />
          <small>{counts.suspected} suspected or confirmed · {counts.linked} linked to snags · {counts.draft} draft</small>
        </div>
      )}

      <div className="kf-toolbar">
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          {FILTERS.map(f => <button key={f} className={`row-btn ${filter === f ? 'vehicle-tab-active' : ''}`} onClick={() => setFilter(f)}>{f}</button>)}
        </div>
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search faults, causes, part numbers" aria-label="Search known faults" />
      </div>

      {loading ? <div className="placeholder-card"><p>Loading...</p></div>
        : shown.length === 0 ? <div className="placeholder-card"><p>{faults.length ? 'No faults match' : 'No known faults for this car yet'}</p></div>
          : groups.map(g => (
            <section key={g.system} className="kf-group">
              <h3 className="kf-group-title">{g.system} <small>{g.faults.length}</small></h3>
              <div className="snag-board">
                {g.faults.map(f => (
                  <FaultCard key={f.id} f={f} refIndex={refIndex} open={openIds.has(f.id)} onToggle={() => toggle(f.id)}
                    snag={f.snag_id ? snagById.get(f.snag_id) : null} procTitles={procTitles}
                    onEdit={() => { setSelected(f); setView('edit') }}
                    onDelete={handleDelete} deleteConfirm={deleteConfirm} setDeleteConfirm={setDeleteConfirm} onStatus={setStatus} />
                ))}
              </div>
            </section>
          ))}
    </div>
  )
}
