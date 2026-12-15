import { useState, useEffect, useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { supabase } from '../lib/supabase'
import { buildClosePlan, matchExistingPart } from '../lib/calc/workorders'
import { toWorkOrderPartRows } from '../lib/ipc/snagParts'
import { localToday } from '../lib/dates'
import { jobToBuySummary } from '../lib/calc/toBuy'
import AddPartPanel from '../components/AddPartPanel'
import { useSubView } from '../lib/useSubView'

const STATUS_BADGE = { Open: 'badge-amber', 'In Progress': 'badge-gold', Closed: 'badge-green', Cancelled: 'badge' }
const STATUSES = ['Open', 'In Progress', 'Closed', 'Cancelled']
const today = localToday
const kes = (n) => (n == null ? '—' : Number(n).toLocaleString())

const EMPTY_WO = {
  title: '', status: 'Open', target_date: '', completed_at: '',
  odometer_km: '', category: '', workshop: '', labour_hours: '', labour_cost_kes: '',
  completion_notes: '', test_drive_result: '', dtc_notes: '', closed_by: '',
}
const EMPTY_PART = { part_name: '', part_number: '', brand: '', status: 'Planned', quantity: 1, unit_cost_kes: '' }

// the columns the header form edits — form state also carries the nested work_order_parts /
// schedule arrays and status/service_log_id from when it was opened, which must never be written
const HEADER_FIELDS = ['title', 'opened_at', 'target_date', 'odometer_km', 'category', 'workshop', 'labour_hours',
  'labour_cost_kes', 'completion_notes', 'test_drive_result', 'dtc_notes', 'closed_by']
const headerPayload = (form) => Object.fromEntries(HEADER_FIELDS.filter(k => k in form).map(k => [k, form[k]]))

const clean = (form) => {
  const out = { ...form }
  Object.keys(out).forEach(k => { if (out[k] === '') out[k] = null })
  return out
}

// ── Header form (create + edit the work_orders row) ──
function HeaderForm({ initial, onSave, saving }) {
  const [form, setForm] = useState({ ...EMPTY_WO, opened_at: localToday(), ...initial })
  const set = (f, v) => setForm(p => ({ ...p, [f]: v }))
  return (
    <form onSubmit={e => { e.preventDefault(); onSave(form) }} className="card" style={{ marginBottom: 16 }}>
      <div className="form-group">
        <label>Job Title *</label>
        <input value={form.title} onChange={e => set('title', e.target.value)} required placeholder="e.g. Major service + front brakes" />
      </div>
      <div className="form-row-2">
        <div className="form-group"><label>Opened</label><input type="date" value={form.opened_at || ''} onChange={e => set('opened_at', e.target.value)} /></div>
        <div className="form-group"><label>Target date</label><input type="date" value={form.target_date || ''} onChange={e => set('target_date', e.target.value)} /></div>
      </div>
      <div className="form-row-2">
        <div className="form-group"><label>Odometer (km)</label><input type="number" value={form.odometer_km || ''} onChange={e => set('odometer_km', e.target.value)} placeholder="record actual km when known" /></div>
        <div className="form-group"><label>Category</label><input value={form.category || ''} onChange={e => set('category', e.target.value)} placeholder="Major Service, Repair…" /></div>
      </div>
      <div className="form-row-2">
        <div className="form-group"><label>Workshop</label><input value={form.workshop || ''} onChange={e => set('workshop', e.target.value)} placeholder="Home garage / shop" /></div>
        <div className="form-group"><label>Closed by</label><input value={form.closed_by || ''} onChange={e => set('closed_by', e.target.value)} placeholder="who did the work" /></div>
      </div>
      <div className="form-row-2">
        <div className="form-group"><label>Labour (hours)</label><input type="number" value={form.labour_hours || ''} onChange={e => set('labour_hours', e.target.value)} /></div>
        <div className="form-group"><label>Labour cost (KES)</label><input type="number" value={form.labour_cost_kes || ''} onChange={e => set('labour_cost_kes', e.target.value)} /></div>
      </div>
      <div className="form-group"><label>Completion notes</label><textarea value={form.completion_notes || ''} onChange={e => set('completion_notes', e.target.value)} rows={2} style={{ resize: 'vertical' }} /></div>
      <div className="form-row-2">
        <div className="form-group"><label>Test drive result</label><input value={form.test_drive_result || ''} onChange={e => set('test_drive_result', e.target.value)} placeholder="e.g. OK, no pulls" /></div>
        <div className="form-group"><label>DTC notes</label><input value={form.dtc_notes || ''} onChange={e => set('dtc_notes', e.target.value)} placeholder="codes seen (DTC log later)" /></div>
      </div>
      <div className="form-actions">
        <button type="submit" className="btn-primary" style={{ width: 'auto', padding: '10px 28px' }} disabled={saving}>{saving ? 'Saving...' : 'Save Job'}</button>
      </div>
    </form>
  )
}

export default function WorkOrders() {
  const { activeVehicle } = useVehicle()
  return <VehicleWorkOrders key={activeVehicle?.id ?? 'no-car'} activeVehicle={activeVehicle} />
}

function VehicleWorkOrders({ activeVehicle }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('All')
  const [view, setView] = useSubView('list')         // list | editor
  const [wo, setWo] = useState(null)                // current WO (with nested parts + schedule links)
  const [schedules, setSchedules] = useState([])    // vehicle's maintenance_schedules
  const [snags, setSnags] = useState([])            // vehicle's snags (open or linked)
  const [currentOdo, setCurrentOdo] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [partForm, setPartForm] = useState(null)    // { ...EMPTY_PART, id? } | null
  const [closeConfirm, setCloseConfirm] = useState(false)
  const [completion, setCompletion] = useState(null)
  const [pendingSchedule, setPendingSchedule] = useState(null)
  const [ipcAddOpen, setIpcAddOpen] = useState(false)
  const [pendingSnag, setPendingSnag] = useState(null) // from Snags "create work order"
  const [pendingSnagTitle, setPendingSnagTitle] = useState('')
  const [pendingSnagIpcParts, setPendingSnagIpcParts] = useState([])

  const fetchList = useCallback(async () => {
    if (!activeVehicle) return
    setLoading(true)
    const [{ data: wos }, { data: f }, { data: s }] = await Promise.all([
      supabase.from('work_orders').select('*, work_order_parts(*)').eq('vehicle_id', activeVehicle.id).order('opened_at', { ascending: false }),
      supabase.from('fuel_logs').select('odometer_km').eq('vehicle_id', activeVehicle.id).order('odometer_km', { ascending: false }).limit(1),
      supabase.from('service_logs').select('odometer_km').eq('vehicle_id', activeVehicle.id).order('odometer_km', { ascending: false }).limit(1),
    ])
    setOrders(wos || [])
    setCurrentOdo(Math.max(Number(f?.[0]?.odometer_km || 0), Number(s?.[0]?.odometer_km || 0)))
    setLoading(false)
  }, [activeVehicle])

  useEffect(() => { fetchList() }, [fetchList])

  // load full editor data for a WO id
  // returns false (and keeps whatever is on screen) if the reload fails
  const openEditor = useCallback(async (woId, viewOpts) => {
    setError(null); setCloseConfirm(false); setPartForm(null)
    const [{ data: woRow, error: eWo }, { data: sch, error: eSch }, { data: sn, error: eSn }] = await Promise.all([
      supabase.from('work_orders').select('*, work_order_parts(*), work_order_schedule_items(maintenance_schedule_id)').eq('id', woId).eq('vehicle_id', activeVehicle.id).single(),
      supabase.from('maintenance_schedules').select('id, item, category, is_active, distance_interval_km, time_interval_months, last_done_odometer, last_done_date').eq('vehicle_id', activeVehicle.id).order('item'),
      supabase.from('snags').select('id, title, status, work_order_id').eq('vehicle_id', activeVehicle.id).order('reported_at', { ascending: false }),
    ])
    const loadError = eWo || eSch || eSn
    if (loadError || !woRow) {
      setError('Could not load the work order: ' + (loadError?.message || 'not found') + ' — check your connection and reopen it.')
      return false
    }
    setWo(woRow); setSchedules(sch || [])
    setSnags((sn || []).filter(s => s.work_order_id === woId || ['Open', 'In Progress'].includes(s.status)))
    setView('editor', viewOpts)
    return true
  }, [activeVehicle, setView])

  // ── create / update header ──
  const saveHeader = async (form) => {
    setSaving(true); setError(null)
    if (wo?.id) {
      const { error: e } = await supabase.from('work_orders').update(clean(headerPayload(form))).eq('id', wo.id)
      if (e) { setError(e.message); setSaving(false); return }
      setSaving(false); await openEditor(wo.id)
    } else {
      if (pendingSchedule) {
        const { data: schedule, error } = await supabase.from('maintenance_schedules')
          .select('id,is_active').eq('id', pendingSchedule.id).eq('vehicle_id', activeVehicle.id).single()
        if (error || !schedule || schedule.is_active === false) {
          setError('This maintenance item is no longer active for this vehicle. Open it again from Maintenance Schedule.')
          setSaving(false)
          return
        }
      }
      const { data, error: e } = await supabase.from('work_orders').insert([{ ...clean(headerPayload(form)), status: 'Open', vehicle_id: activeVehicle.id }]).select('id').single()
      if (e) { setError(e.message); setSaving(false); return }
      // the WO now exists: run both follow-ups, then clear the pending snag state either way so
      // it can't leak into the next "+ New Job"
      const problems = []
      if (pendingSchedule) {
        const { error: scheduleError } = await supabase.from('work_order_schedule_items')
          .insert([{ work_order_id: data.id, maintenance_schedule_id: pendingSchedule.id }])
        if (scheduleError) problems.push('linking the maintenance item failed (' + scheduleError.message + ') — link it below before closing')
        setPendingSchedule(null)
      }
      if (pendingSnag) {
        const { error: snagError } = await supabase.from('snags').update({ work_order_id: data.id }).eq('id', pendingSnag)
        if (snagError) problems.push('linking the snag failed (' + snagError.message + ') — link it below')
      }
      const ipcRows = toWorkOrderPartRows(pendingSnagIpcParts, data.id)
      if (ipcRows.length > 0) {
        const { error: partError } = await supabase.from('work_order_parts').insert(ipcRows)
        if (partError) problems.push('adding the snag\'s IPC parts failed (' + partError.message + ') — add them with + Part')
      }
      clearPendingSnag()
      setSaving(false)
      if (problems.length) await reopenWithError(data.id, 'Work order saved, but ' + problems.join('; and '))
      else await openEditor(data.id)
    }
  }

  const clearPendingSnag = () => { setPendingSnag(null); setPendingSnagTitle(''); setPendingSnagIpcParts([]) }

  // openEditor clears the error banner, so reload first and then show the message
  const reopenWithError = async (woId, message) => {
    const reloaded = await openEditor(woId)
    setError(reloaded ? message : message + ' (The page could not reload either — check your connection.)')
  }

  const linkedScheduleIds = new Set((wo?.work_order_schedule_items || []).map(l => l.maintenance_schedule_id))
  const toggleSchedule = async (sid) => {
    const { error: e } = linkedScheduleIds.has(sid)
      ? await supabase.from('work_order_schedule_items').delete().eq('work_order_id', wo.id).eq('maintenance_schedule_id', sid)
      : await supabase.from('work_order_schedule_items').insert([{ work_order_id: wo.id, maintenance_schedule_id: sid }])
    if (e) return reopenWithError(wo.id, 'Could not update schedule link: ' + e.message)
    await openEditor(wo.id)
  }
  const toggleSnag = async (snag) => {
    const linked = snag.work_order_id === wo.id
    const { error: e } = await supabase.from('snags').update({ work_order_id: linked ? null : wo.id }).eq('id', snag.id)
    if (e) return reopenWithError(wo.id, 'Could not update snag link: ' + e.message)
    await openEditor(wo.id)
  }

  // ── parts line items ──
  const savePart = async (form) => {
    setSaving(true); setError(null)
    const qty = parseFloat(form.quantity), unit = parseFloat(form.unit_cost_kes)
    const payload = { ...clean(form), work_order_id: wo.id, total_cost_kes: (!isNaN(qty) && !isNaN(unit)) ? qty * unit : null }
    const res = form.id ? await supabase.from('work_order_parts').update(payload).eq('id', form.id)
      : await supabase.from('work_order_parts').insert([payload])
    if (res.error) { setError(res.error.message); setSaving(false); return }
    setSaving(false); setPartForm(null); await openEditor(wo.id)
  }
  const deletePart = async (id) => {
    const { error: e } = await supabase.from('work_order_parts').delete().eq('id', id)
    if (e) return reopenWithError(wo.id, 'Could not delete part: ' + e.message)
    await openEditor(wo.id)
  }

  const setStatus = async (status) => {
    const { error: e } = await supabase.from('work_orders').update({ status }).eq('id', wo.id)
    if (e) return reopenWithError(wo.id, 'Could not change status: ' + e.message)
    await openEditor(wo.id)
  }

  // ── the close action: execute buildClosePlan ──
  const linkedSchedules = () => schedules.filter(s => linkedScheduleIds.has(s.id))
  const linkedSnags = () => snags.filter(s => s.work_order_id === wo.id)
  // Every write is checked. On failure we stop, reload and show which step failed; closing again
  // is safe — the service log is found and updated (not re-inserted), fitted parts already copied
  // are skipped or re-linked, and the schedule/snag/WO patches just set the same values again.
  const executeClose = async () => {
    if (saving || (linkedSchedules().length && completion?.jobId !== wo.id)) return
    setSaving(true); setError(null)
    const fail = async (msg) => { setCloseConfirm(false); await reopenWithError(wo.id, 'Close stopped — ' + msg + '. Anything already saved is kept; press Close job again to finish.') }
    try {
      // a previous attempt may have written the service log but not linked it yet
      let serviceLogId = wo.service_log_id || null
      if (!serviceLogId) {
        const { data: prior, error: e0 } = await supabase.from('service_logs').select('id').eq('work_order_id', wo.id).order('created_at', { ascending: true }).limit(1)
        if (e0) return await fail('Checking for an earlier service log failed: ' + e0.message)
        serviceLogId = prior?.[0]?.id || null
      }
      let plan
      try {
        plan = buildClosePlan({ ...wo, service_log_id: serviceLogId }, wo.work_order_parts || [],
          linkedSchedules(), linkedSnags(), currentOdo, today(), linkedSchedules().length ? completion : null)
      }
      catch (e) { return await fail(e.message) }

      // 1. service log (labour only), linked to the WO straight away so a retry finds it;
      //    on a retry it is updated so header fixes made in between are recorded
      if (plan.serviceLogId) {
        const { error: e1 } = await supabase.from('service_logs').update(plan.serviceLog).eq('id', plan.serviceLogId)
        if (e1) return await fail('Service log: ' + e1.message)
      } else {
        const { data: sl, error: e1 } = await supabase.from('service_logs').insert([plan.serviceLog]).select('id').single()
        if (e1) return await fail('Service log: ' + e1.message)
        serviceLogId = sl.id
      }
      const { error: eLink } = await supabase.from('work_orders').update({ service_log_id: serviceLogId }).eq('id', wo.id)
      if (eLink) return await fail('Linking the service log: ' + eLink.message)
      // 2. fitted parts → parts table; link parts_id back on the WO part. A part copied on an
      //    earlier attempt whose link-back failed is re-linked instead of copied again.
      let existingParts = []
      if (plan.partsRows.length > 0) {
        const { data: ex, error: eEx } = await supabase.from('parts').select('id, work_order_id, part_name, part_number, quantity').eq('work_order_id', wo.id)
        if (eEx) return await fail('Checking for parts copied earlier: ' + eEx.message)
        existingParts = ex || []
      }
      const claimed = new Set((wo.work_order_parts || []).map(p => p.parts_id).filter(Boolean))
      for (const pr of plan.partsRows) {
        const { _woPartId, ...row } = pr
        let partId = matchExistingPart(row, existingParts, claimed)
        if (!partId) {
          const { data: p, error: e2 } = await supabase.from('parts').insert([row]).select('id').single()
          if (e2) return await fail('Parts (' + row.part_name + '): ' + e2.message)
          partId = p.id
        }
        claimed.add(partId)
        const { error: e2b } = await supabase.from('work_order_parts').update({ parts_id: partId }).eq('id', _woPartId)
        if (e2b) return await fail('Linking part ' + row.part_name + ': ' + e2b.message)
      }
      // 2b. parts bought earlier from the To buy page: Purchased → Fitted
      for (const fl of plan.fitLinked) {
        const { error: eFit } = await supabase.from('parts').update(fl.patch).eq('id', fl.id)
        if (eFit) return await fail('Marking a bought part fitted: ' + eFit.message)
      }
      // 3. schedule completions
      for (const su of plan.scheduleUpdates) {
        const { error: e3 } = await supabase.from('maintenance_schedules').update(su.patch).eq('id', su.id)
        if (e3) return await fail('Schedule item: ' + e3.message)
      }
      // 4. snag resolutions
      for (const nu of plan.snagUpdates) {
        const { error: e4 } = await supabase.from('snags').update(nu.patch).eq('id', nu.id)
        if (e4) return await fail('Snag: ' + e4.message)
      }
      // 5. WO closed — last, so a mid-way failure leaves it open and re-runnable
      const { error: e5 } = await supabase.from('work_orders').update({ ...plan.woUpdate.patch, service_log_id: serviceLogId }).eq('id', wo.id)
      if (e5) return await fail('Closing the work order: ' + e5.message)
      setCompletion(null)
      setCloseConfirm(false); await openEditor(wo.id)
      if (linkedSchedules().length > plan.scheduleUpdates.length)
        setError('Job logged. A newer maintenance completion was kept unchanged.')
    } catch (e) {
      await fail('Unexpected error: ' + (e?.message || e))
    } finally {
      setSaving(false)
    }
  }

  // entry point from the To buy page: state.openJob = work order id
  useEffect(() => {
    const id = location.state?.openJob
    if (id && view === 'list' && !loading) {
      navigate(location.pathname, { replace: true, state: {} }) // clear so it doesn't re-fire
      // async like every other load; keeps setState out of the effect body. The editor replaces
      // this history entry, so Back returns to the page that opened the job.
      queueMicrotask(() => openEditor(id, { replace: true }))
    }
  }, [location, view, loading, navigate, openEditor])

  // entry point from Snags: ?create + state.snag
  useEffect(() => {
    const st = location.state
    if (st?.newFromSchedule?.id && st.newFromSchedule.vehicleId === activeVehicle?.id && view === 'list' && !loading) {
      clearPendingSnag()
      setPendingSchedule(st.newFromSchedule)
      setWo(null)
      setView('editor', { replace: true })
    } else if (st?.newFromSnag && view === 'list' && !loading) {
      setPendingSchedule(null)
      setPendingSnag(st.newFromSnag.id)
      setPendingSnagTitle(st.newFromSnag.title || '')
      setPendingSnagIpcParts(st.newFromSnag.ipcParts || [])
      setWo(null)
      setView('editor', { replace: true }) // replaces this entry (and clears the one-shot state), so Back returns to Snags
    }
  }, [location, view, loading, setView, activeVehicle?.id])

  // ───────── editor ─────────
  if (view === 'editor') {
    const parts = wo?.work_order_parts || []
    const partsTotal = parts.filter(p => p.status === 'Fitted').reduce((s, p) => s + Number(p.total_cost_kes || 0), 0)
    const isClosed = wo?.status === 'Closed' || wo?.status === 'Cancelled'
    const draftTitle = pendingSchedule?.title ?? (pendingSnag ? `Fix: ${pendingSnagTitle}` : '')
    const scheduleLinks = linkedSchedules()
    const distanceRequired = scheduleLinks.some(item => Number(item.distance_interval_km) > 0)
    return (
      <div className="page">
        <div className="page-header">
          <button className="row-btn" onClick={() => { setWo(null); setPendingSchedule(null); clearPendingSnag(); setIpcAddOpen(false); setView('list'); fetchList() }} style={{ marginBottom: 8 }}>← Back</button>
          <h2>{wo?.id ? wo.title : 'New Work Order'} {wo?.id && <span className={`badge ${STATUS_BADGE[wo.status]}`}>{wo.status}</span>}</h2>
          <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}{currentOdo ? ` · now ${currentOdo.toLocaleString()} km` : ''}</p>
        </div>
        {error && <div className="form-error">{error}</div>}

        <HeaderForm initial={wo?.id ? wo : { ...EMPTY_WO, title: draftTitle, category: pendingSchedule?.category === '—' ? '' : pendingSchedule?.category }} onSave={saveHeader} saving={saving} />

        {!wo?.id ? (
          <p className="page-sub">
            {pendingSchedule ? 'Saving this job links it to the maintenance item. Close the job only after the work is done.' : 'Save the job to add parts, link snags and schedule items, and close it.'}
            {pendingSnagIpcParts.length > 0 ? ` ${pendingSnagIpcParts.length} IPC part(s) will be added as planned parts.` : ''}
          </p>
        ) : (
          <>
            {/* status actions */}
            {!isClosed && (
              <div className="card" style={{ marginBottom: 16 }}>
                <div className="card-label">Status</div>
                <div className="row-actions" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                  {wo.status === 'Open' && <button className="row-btn" onClick={() => setStatus('In Progress')}>Start (In Progress)</button>}
                  <button className="btn-primary" style={{ width: 'auto', padding: '8px 20px' }} onClick={() => {
                    if (completion?.jobId !== wo.id)
                      setCompletion({ jobId: wo.id, date: today(), odometer: wo.odometer_km ?? '' })
                    setCloseConfirm(true)
                  }}>Close job →</button>
                  <button className="row-btn row-btn-danger" onClick={() => setStatus('Cancelled')}>Cancel job</button>
                </div>
                {closeConfirm && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                    <p>Closing will record <strong>KES {kes(wo.labour_cost_kes || 0)} labour</strong> to the Service Log, fit <strong>{parts.filter(p => p.status === 'Fitted').length}</strong> part(s), complete <strong>{linkedSchedules().length}</strong> schedule item(s), and resolve <strong>{linkedSnags().length}</strong> snag(s).</p>
                    {scheduleLinks.length > 0 && <>
                      <p className="page-sub">Completing: {scheduleLinks.map(item => item.item).join(', ')}</p>
                      <div className="form-row-2">
                        <label>Actual completion date<input type="date" max={today()} value={completion?.date ?? ''}
                          onChange={e => { const date = e.target.value; setCompletion(previous => ({ ...previous, date })) }} /></label>
                        <label>Actual odometer in km{distanceRequired ? ' (required)' : ' (optional)'}
                          <input type="number" min="0" step="1" value={completion?.odometer ?? ''}
                            onChange={e => { const odometer = e.target.value; setCompletion(previous => ({ ...previous, odometer })) }} />
                        </label>
                      </div>
                    </>}
                    <div className="row-actions">
                      <button className="btn-primary" style={{ width: 'auto', padding: '8px 20px' }} onClick={executeClose} disabled={saving}>{saving ? 'Closing…' : 'Confirm close'}</button>
                      <button className="row-btn" onClick={() => setCloseConfirm(false)}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {isClosed && wo.service_log_id && <div className="card" style={{ marginBottom: 16 }}><div className="card-label">{wo.status}</div><p className="page-sub">Recorded to the Service Log · labour KES {kes(wo.labour_cost_kes)} + parts KES {kes(partsTotal)}.</p></div>}

            {/* schedule items */}
            <h3 style={{ marginTop: 8 }}>Schedule items serviced</h3>
            {schedules.length === 0 ? <p className="page-sub">No schedule items on this vehicle.</p> : (
              <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                {schedules.filter(s => s.is_active !== false || linkedScheduleIds.has(s.id)).map(s => (
                  <button key={s.id} className={`row-btn ${linkedScheduleIds.has(s.id) ? 'vehicle-tab-active' : ''}`} disabled={isClosed} onClick={() => toggleSchedule(s.id)}>
                    {linkedScheduleIds.has(s.id) ? '✓ ' : '+ '}{s.item}
                  </button>
                ))}
              </div>
            )}

            {/* snags */}
            <h3>Snags addressed</h3>
            {snags.length === 0 ? <p className="page-sub">No open snags on this vehicle.</p> : (
              <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                {snags.map(s => (
                  <button key={s.id} className={`row-btn ${s.work_order_id === wo.id ? 'vehicle-tab-active' : ''}`} disabled={isClosed} onClick={() => toggleSnag(s)}>
                    {s.work_order_id === wo.id ? '✓ ' : '+ '}{s.title}
                  </button>
                ))}
              </div>
            )}

            {/* parts */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Parts{jobToBuySummary(wo) && <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)', textTransform: 'none', letterSpacing: 0 }}> · {jobToBuySummary(wo)}</span>}</h3>
              {!isClosed && <div className="row-actions">
                <button className="row-btn" onClick={() => setIpcAddOpen(o => !o)}>{ipcAddOpen ? 'Close search' : '+ From IPC'}</button>
                <button className="row-btn" onClick={() => setPartForm({ ...EMPTY_PART })}>+ Part</button>
              </div>}
            </div>
            {ipcAddOpen && !isClosed && (
              <AddPartPanel vehicles={[activeVehicle]} initialVehicleId={activeVehicle.id} fixedJobId={wo.id}
                onAdded={() => openEditor(wo.id)} onClose={() => setIpcAddOpen(false)} />
            )}
            {partForm && (
              <form onSubmit={e => { e.preventDefault(); savePart(partForm) }} className="card" style={{ marginBottom: 12 }}>
                <div className="form-row-2">
                  <div className="form-group"><label>Part name *</label><input value={partForm.part_name} onChange={e => setPartForm(p => ({ ...p, part_name: e.target.value }))} required /></div>
                  <div className="form-group"><label>Status</label><select value={partForm.status} onChange={e => setPartForm(p => ({ ...p, status: e.target.value }))}><option>Planned</option><option>Fitted</option></select></div>
                </div>
                <div className="form-row-2">
                  <div className="form-group"><label>Part number</label><input value={partForm.part_number || ''} onChange={e => setPartForm(p => ({ ...p, part_number: e.target.value }))} /></div>
                  <div className="form-group"><label>Brand</label><input value={partForm.brand || ''} onChange={e => setPartForm(p => ({ ...p, brand: e.target.value }))} /></div>
                </div>
                <div className="form-row-2">
                  <div className="form-group"><label>Quantity</label><input type="number" value={partForm.quantity} onChange={e => setPartForm(p => ({ ...p, quantity: e.target.value }))} /></div>
                  <div className="form-group"><label>Unit cost (KES)</label><input type="number" value={partForm.unit_cost_kes || ''} onChange={e => setPartForm(p => ({ ...p, unit_cost_kes: e.target.value }))} /></div>
                </div>
                <div className="form-actions">
                  <button type="button" className="btn-secondary" onClick={() => setPartForm(null)}>Cancel</button>
                  <button type="submit" className="btn-primary" style={{ width: 'auto', padding: '8px 20px' }} disabled={saving}>Save Part</button>
                </div>
              </form>
            )}
            {parts.length === 0 ? <p className="page-sub">No parts added.</p> : (
              <div className="table-wrapper">
                <table className="data-table">
                  <thead><tr><th>Part</th><th>Status</th><th>Qty</th><th>Total</th><th></th></tr></thead>
                  <tbody>
                    {parts.map(p => (
                      <tr key={p.id}>
                        <td className="primary">{p.part_name}{p.brand && <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>{p.brand} {p.part_number}</div>}</td>
                        <td><span className={`badge ${p.status === 'Fitted' ? 'badge-green' : p.parts_id ? 'badge-gold' : 'badge-amber'}`}>{p.status === 'Planned' && p.parts_id ? 'Bought' : p.status}</span></td>
                        <td>{p.quantity}</td>
                        <td className="mono">{kes(p.total_cost_kes)}</td>
                        <td>{!isClosed && <div className="row-actions">
                          <button className="row-btn" onClick={() => setPartForm({ ...p, unit_cost_kes: p.unit_cost_kes ?? '' })}>Edit</button>
                          <button className="row-btn row-btn-danger" onClick={() => deletePart(p.id)}>Delete</button>
                        </div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  // ───────── list ─────────
  const shown = filter === 'All' ? orders : orders.filter(o => o.status === filter)
  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div><h2>Work Orders</h2><p className="page-sub">{activeVehicle?.name} · job cards for repairs &amp; services</p></div>
        <button className="btn-primary" style={{ width: 'auto', padding: '10px 24px' }} onClick={() => { clearPendingSnag(); setWo(null); setView('editor') }}>+ New Job</button>
      </div>

      <div className="row-actions" style={{ marginBottom: 16, flexWrap: 'wrap' }}>
        {['All', ...STATUSES].map(f => (
          <button key={f} className={`row-btn ${filter === f ? 'vehicle-tab-active' : ''}`} onClick={() => setFilter(f)}>{f}</button>
        ))}
      </div>

      {loading ? <div className="placeholder-card"><p>Loading...</p></div>
        : shown.length === 0 ? <div className="placeholder-card"><span>🛠</span><p>No work orders{filter !== 'All' ? ` (${filter})` : ''} yet</p></div>
          : (
            <div className="table-wrapper">
              <table className="data-table">
                <thead><tr><th>Job</th><th>Status</th><th>To buy</th><th>Opened</th><th>Labour+Parts</th><th></th></tr></thead>
                <tbody>
                  {shown.map(o => {
                    const pTotal = (o.work_order_parts || []).filter(p => p.status === 'Fitted').reduce((s, p) => s + Number(p.total_cost_kes || 0), 0)
                    return (
                      <tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => openEditor(o.id)}>
                        <td className="primary">{o.title}{o.category && <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>{o.category}</div>}</td>
                        <td><span className={`badge ${STATUS_BADGE[o.status]}`}>{o.status}</span></td>
                        <td style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{jobToBuySummary(o) || '—'}</td>
                        <td className="mono" style={{ fontSize: 12 }}>{o.opened_at}</td>
                        <td className="mono" style={{ fontSize: 12 }}>{kes(Number(o.labour_cost_kes || 0) + pTotal)}</td>
                        <td><button className="row-btn" onClick={() => openEditor(o.id)}>Open →</button></td>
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
