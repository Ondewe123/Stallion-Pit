import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { supabase } from '../lib/supabase'
import { DUE_SOON_KM, DUE_SOON_DAYS, evaluate, computeNextDue, recomputeMaintenanceEdit, byUrgency } from '../lib/calc/maintenance'
import { useSubView } from '../lib/useSubView'
import ProcedureSchedule, { useProcedureSchedule } from '../components/ProcedureSchedule'
import MaintenanceTaskCard from '../components/MaintenanceTaskCard'
import { findTaskCard } from '../lib/calc/maintenanceTaskCard'
import { isTracked, linkedMaintenanceOrders, maintenanceCategory } from '../lib/calc/procedureSchedule'
import '../styles/maintenance.css'

const PRIORITY = { 1: { label: 'Critical', badge: 'badge-red' }, 2: { label: 'High', badge: 'badge-amber' }, 3: { label: 'Normal', badge: 'badge-gold' }, 4: { label: 'Low', badge: 'badge' } }
const DIFF_BADGE = { Easy: 'badge-green', Moderate: 'badge-gold', Hard: 'badge-amber', Pro: 'badge-red' }
const DIFFICULTIES = ['Easy', 'Moderate', 'Hard', 'Pro']
const thr = (v) => (v == null ? undefined : Number(v))

const EMPTY_FORM = {
  item: '',
  category: '',
  distance_interval_km: '',
  time_interval_months: '',
  last_done_odometer: '',
  last_done_date: '',
  next_due_odometer: '',
  next_due_date: '',
  priority: 3,
  diy_difficulty: '',
  parts_needed: '',
  consumables_needed: '',
  torque_spec: '',
  warn_threshold_km: '',
  warn_threshold_days: '',
  notes: '',
}

const kmText = (remKm) => remKm == null ? null
  : remKm < 0 ? `OVERDUE by ${Math.abs(remKm).toLocaleString()} km` : `in ${remKm.toLocaleString()} km`
const dayText = (remDays) => remDays == null ? null
  : remDays < 0 ? `OVERDUE by ${Math.abs(remDays)} d` : `in ${remDays} d`

const STATUS_META = {
  overdue: { badge: 'badge-red', label: 'Overdue' },
  unanchored: { badge: 'badge', label: 'No due date or km' },
  soon: { badge: 'badge-amber', label: 'Due soon' },
  ok: { badge: 'badge-green', label: 'OK' },
}

function MaintForm({ initial = EMPTY_FORM, onSave, onCancel, saving }) {
  const [form, setForm] = useState({ ...EMPTY_FORM, ...initial })
  const [dueOverrides, setDueOverrides] = useState({})
  const set = (field, value) => {
    if (field === 'next_due_odometer' || field === 'next_due_date')
      setDueOverrides(current => ({ ...current, [field]: true }))
    setForm(f => ({ ...f, [field]: value }))
  }
  const computed = recomputeMaintenanceEdit(form, initial, dueOverrides)
  const dueValue = field => (dueOverrides[field] ? form[field] : computed[field]) ?? ''
  const handleSubmit = (e) => { e.preventDefault(); onSave(form, dueOverrides) }

  return (
    <form onSubmit={handleSubmit} className="maint-form">
      <div className="form-group">
        <label>Item *</label>
        <input value={form.item} onChange={e => set('item', e.target.value)}
          placeholder="e.g. Engine Oil &amp; Filter" required />
      </div>

      <div className="form-row-2">
        <div className="form-group">
          <label>Every (km)</label>
          <input type="number" value={form.distance_interval_km}
            onChange={e => set('distance_interval_km', e.target.value)} placeholder="e.g. 8000" />
        </div>
        <div className="form-group">
          <label>Every (months)</label>
          <input type="number" value={form.time_interval_months}
            onChange={e => set('time_interval_months', e.target.value)} placeholder="e.g. 12" />
        </div>
      </div>

      <div className="form-row-2">
        <div className="form-group">
          <label>Last Done (odometer km)</label>
          <input type="number" value={form.last_done_odometer}
            onChange={e => set('last_done_odometer', e.target.value)} placeholder="optional" />
        </div>
        <div className="form-group">
          <label>Last Done (date)</label>
          <input type="date" value={form.last_done_date}
            onChange={e => set('last_done_date', e.target.value)} />
        </div>
      </div>

      <div className="form-row-2">
        <div className="form-group">
          <label>Next Due (odometer km)</label>
          <input type="number" value={dueValue('next_due_odometer')}
            onChange={e => set('next_due_odometer', e.target.value)} placeholder="auto from interval if blank" />
        </div>
        <div className="form-group">
          <label>Next Due (date)</label>
          <input type="date" value={dueValue('next_due_date')}
            onChange={e => set('next_due_date', e.target.value)} />
        </div>
      </div>

      <p className="page-sub">Changing an interval or its last-done reading recalculates that due target. You can enter a different target if needed.</p>

      <div className="form-row-2">
        <div className="form-group">
          <label>Priority</label>
          <select value={form.priority ?? 3} onChange={e => set('priority', e.target.value)}>
            {[1, 2, 3, 4].map(p => <option key={p} value={p}>{p} — {PRIORITY[p].label}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label>DIY Difficulty</label>
          <select value={form.diy_difficulty || ''} onChange={e => set('diy_difficulty', e.target.value)}>
            <option value="">—</option>
            {DIFFICULTIES.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
      </div>

      <div className="form-row-2">
        <div className="form-group">
          <label>Category</label>
          <input value={form.category || ''} onChange={e => set('category', e.target.value)} placeholder="Engine, Brakes, …" />
        </div>
        <div className="form-group">
          <label>Torque Spec</label>
          <input value={form.torque_spec || ''} onChange={e => set('torque_spec', e.target.value)} placeholder="e.g. Sump plug 25 Nm" />
        </div>
      </div>

      <div className="form-row-2">
        <div className="form-group">
          <label>Warn before (km)</label>
          <input type="number" value={form.warn_threshold_km || ''} onChange={e => set('warn_threshold_km', e.target.value)} placeholder={`default ${DUE_SOON_KM}`} />
        </div>
        <div className="form-group">
          <label>Warn before (days)</label>
          <input type="number" value={form.warn_threshold_days || ''} onChange={e => set('warn_threshold_days', e.target.value)} placeholder={`default ${DUE_SOON_DAYS}`} />
        </div>
      </div>

      <div className="form-group">
        <label>Parts Needed</label>
        <input value={form.parts_needed || ''} onChange={e => set('parts_needed', e.target.value)} placeholder="e.g. Oil filter element" />
      </div>
      <div className="form-group">
        <label>Consumables</label>
        <input value={form.consumables_needed || ''} onChange={e => set('consumables_needed', e.target.value)} placeholder="e.g. ~5 L 5W-40" />
      </div>

      <div className="form-group">
        <label>Notes</label>
        <textarea value={form.notes} onChange={e => set('notes', e.target.value)}
          placeholder="Any notes..." rows={2} style={{ resize: 'vertical' }} />
      </div>

      <div className="form-actions">
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="btn-primary"
          style={{ width: 'auto', padding: '10px 28px' }} disabled={saving}>
          {saving ? 'Saving...' : 'Save Item'}
        </button>
      </div>
    </form>
  )
}

export default function Maintenance() {
  const { activeVehicle } = useVehicle()
  return <VehicleMaintenance key={activeVehicle?.id ?? 'no-car'} activeVehicle={activeVehicle} />
}

function VehicleMaintenance({ activeVehicle }) {
  const reference = useProcedureSchedule(activeVehicle)
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [currentOdo, setCurrentOdo] = useState(0)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useSubView('list')
  const [selected, setSelected] = useState(null)
  const [draft, setDraft] = useState(null)
  const [scheduleReadFailed, setScheduleReadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [listError, setListError] = useState(null) // list-view actions (delete / mark done)
  const [deleteConfirm, setDeleteConfirm] = useState(null)

  const fetchData = useCallback(async () => {
    if (!activeVehicle) return
    setLoading(true)
    const [{ data: rows, error: scheduleError }, { data: f }, { data: s }] = await Promise.all([
      supabase.from('maintenance_schedules').select('*,work_order_schedule_items(work_orders(id,vehicle_id,status,completed_at))').eq('vehicle_id', activeVehicle.id)
        .order('next_due_odometer', { ascending: true, nullsFirst: false }),
      supabase.from('fuel_logs').select('odometer_km').eq('vehicle_id', activeVehicle.id)
        .order('odometer_km', { ascending: false }).limit(1),
      supabase.from('service_logs').select('odometer_km').eq('vehicle_id', activeVehicle.id)
        .order('odometer_km', { ascending: false }).limit(1),
    ])
    setItems(rows || [])
    setScheduleReadFailed(!!scheduleError)
    if (scheduleError) setListError('Could not load the tracked maintenance schedule.')
    setCurrentOdo(Math.max(Number(f?.[0]?.odometer_km || 0), Number(s?.[0]?.odometer_km || 0)))
    setLoading(false)
  }, [activeVehicle])

  useEffect(() => { fetchData() }, [fetchData])

  const clean = (form, previous, dueOverrides) => {
    const out = Object.fromEntries(Object.keys(EMPTY_FORM).map(k => [k, form[k]]))
    Object.keys(out).forEach(k => { if (out[k] === '') out[k] = null })
    out.vehicle_id = activeVehicle.id
    return previous ? recomputeMaintenanceEdit(out, previous, dueOverrides) : computeNextDue(out)
  }

  const handleAdd = async (form) => {
    setSaving(true); setError(null)
    const { error } = await supabase.from('maintenance_schedules').insert([clean(form)])
    if (error) { setError(error.message); setSaving(false); return }
    await fetchData(); setSaving(false); setView('list')
  }

  const handleEdit = async (form, dueOverrides) => {
    setSaving(true); setError(null)
    const { error } = await supabase.from('maintenance_schedules').update(clean(form, selected, dueOverrides)).eq('id', selected.id).eq('vehicle_id', activeVehicle.id)
    if (error) { setError(error.message); setSaving(false); return }
    await fetchData(); setSaving(false); setView('list')
  }

  const handleDelete = async (id) => {
    setListError(null)
    const { error: e } = await supabase.from('maintenance_schedules').delete().eq('id', id)
    setDeleteConfirm(null)
    if (e) setListError('Could not delete item: ' + e.message)
    await fetchData()
  }

  const startWork = item => {
    const open = linkedMaintenanceOrders(item).find(wo => ['Open', 'In Progress'].includes(wo.status))
    navigate('/work-orders', { state: open
      ? { openJob: open.id }
      : { newFromSchedule: { id: item.id, vehicleId: activeVehicle.id, title: item.item, category: maintenanceCategory(item) } } })
  }

  const draftFromProcedure = rule => ({
    ...EMPTY_FORM, item: rule.item, category: rule.category,
    distance_interval_km: rule.km ?? '', time_interval_months: rule.months,
    notes: `Source: ${rule.reference} · ${rule.source.title}`,
  })

  const trackComponents = async rules => {
    setSaving(true)
    setListError(null)
    try {
      // Recheck visible existing items immediately before adding; never reset their
      // intervals or write a last-done / next-due anchor as part of importing.
      const { data, error } = await supabase.from('maintenance_schedules').select('item,is_active')
        .eq('vehicle_id', activeVehicle.id)
      if (error) { setListError('Could not check existing reminders. Nothing was added.'); return }
      const pending = rules.filter(rule => !isTracked(rule, data || []))
      if (!pending.length) return
      const { error: insertError } = await supabase.from('maintenance_schedules')
        .insert(pending.map(rule => clean(draftFromProcedure(rule))))
      if (insertError) setListError('Could not add the component jobs: ' + insertError.message)
      else await fetchData()
    } finally { setSaving(false) }
  }

  const evaluated = items
    .map(it => ({ ...it, ...evaluate(it, currentOdo, { dueSoonKm: thr(it.warn_threshold_km), dueSoonDays: thr(it.warn_threshold_days) }) }))
    .map(it => it.status === 'ok' && it.next_due_odometer == null && it.next_due_date == null
      ? { ...it, status: 'unanchored' } : it)
    .sort(byUrgency)
  const overdueCount = evaluated.filter(e => e.status === 'overdue').length
  const soonCount = evaluated.filter(e => e.status === 'soon').length

  if (!activeVehicle) return (
    <div className="page">
      <div className="page-header"><h2>Maintenance Schedule</h2></div>
      <div className="placeholder-card"><span>📅</span><p>Select a vehicle to view its schedule</p></div>
    </div>
  )

  if (view === 'add') return (
    <div className="page">
      <div className="page-header">
        <h2>Add Schedule Item</h2>
        <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}</p>
      </div>
      {error && <div className="form-error">{error}</div>}
      <MaintForm initial={draft?.vehicleId === activeVehicle.id ? draft.form : EMPTY_FORM} onSave={handleAdd} onCancel={() => setView('list')} saving={saving} />
    </div>
  )

  if (view === 'edit' && selected) return (
    <div className="page">
      <div className="page-header">
        <h2>Edit Schedule Item</h2>
        <p className="page-sub">{selected.item}</p>
      </div>
      {error && <div className="form-error">{error}</div>}
      <MaintForm
        initial={{
          ...selected,
          last_done_date: selected.last_done_date?.split('T')[0] || selected.last_done_date || '',
          next_due_date: selected.next_due_date?.split('T')[0] || selected.next_due_date || '',
        }}
        onSave={handleEdit}
        onCancel={() => setView('list')}
        saving={saving}
      />
    </div>
  )

  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h2>Maintenance Schedule</h2>
          <p className="page-sub">
            {activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}
            {currentOdo ? ` · now at ${currentOdo.toLocaleString()} km` : ''}
          </p>
        </div>
        <div className="row-actions" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button className="row-btn" onClick={() => navigate('/templates')}>📋 Apply a template</button>
          <button className="btn-primary" style={{ width: 'auto', padding: '10px 24px' }}
            onClick={() => { setDraft(null); setView('add') }}>
            + Add Item
          </button>
        </div>
      </div>
      {listError && <div className="form-error">{listError}</div>}

      {items.length > 0 && (
        <div className="fuel-stats-grid">
          <div className="card">
            <div className="card-label">Overdue</div>
            <div className="card-value" style={{ color: overdueCount ? 'var(--danger-strong)' : undefined }}>{overdueCount}</div>
            <div className="card-sub">past due</div>
          </div>
          <div className="card">
            <div className="card-label">Due Soon</div>
            <div className="card-value" style={{ color: soonCount ? 'var(--warning-strong)' : undefined }}>{soonCount}</div>
            <div className="card-sub">within {DUE_SOON_KM.toLocaleString()} km / {DUE_SOON_DAYS} d</div>
          </div>
          <div className="card">
            <div className="card-label">Total Items</div>
            <div className="card-value">{items.length}</div>
            <div className="card-sub">tracked</div>
          </div>
        </div>
      )}

      <ProcedureSchedule reference={reference} items={items}
        loading={loading} trackerUnavailable={scheduleReadFailed} saving={saving}
        onTrackAll={trackComponents} onTrack={rule => {
          setDraft({ vehicleId: activeVehicle.id, form: draftFromProcedure(rule) })
          setView('add')
        }} />
      {loading ? (
        <div className="placeholder-card"><p>Loading...</p></div>
      ) : scheduleReadFailed ? null : items.length === 0 ? (
        <div className="placeholder-card">
          <span>📅</span>
          <p>No schedule items yet — add a service interval</p>
        </div>
      ) : (
        <div className="table-wrapper">
          <div style={{ fontSize: 12, color: 'var(--text-faint)', padding: '0 0 8px 2px' }}>
            Sorted by most due first — overdue, then soonest (km or date, whichever comes first)
          </div>
          <table className="data-table maintenance-tracker">
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th>Priority</th>
                <th>Interval</th>
                <th>Next Due</th>
                <th>Remaining</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {evaluated.map(it => {
                const meta = STATUS_META[it.status]
                const interval = [
                  it.distance_interval_km ? `${Number(it.distance_interval_km).toLocaleString()} km` : null,
                  it.time_interval_months ? `${Number(it.time_interval_months)} mo` : null,
                ].filter(Boolean).join(' / ') || '—'
                const nextDue = [
                  it.next_due_odometer ? `${Number(it.next_due_odometer).toLocaleString()} km` : null,
                  it.next_due_date || null,
                ].filter(Boolean).join(' · ') || '—'
                const pri = PRIORITY[it.priority] || PRIORITY[3]
                const orders = linkedMaintenanceOrders(it)
                const history = orders.filter(wo => wo.status === 'Closed').sort((a,b) => (b.completed_at || '').localeCompare(a.completed_at || ''))
                const jobLabel = orders.some(wo => ['Open','In Progress'].includes(wo.status)) ? 'Open work order' : 'New work order'
                return (
                  <tr key={it.id}>
                    <td className="primary maintenance-tracker-item"><MaintenanceTaskCard label={it.item} card={findTaskCard(reference.cards, it)} /></td>
                    <td>{maintenanceCategory(it)}</td>
                    <td><span className={`badge ${pri.badge}`}>{pri.label}</span></td>
                    <td className="mono" style={{ fontSize: 12 }}>{interval}</td>
                    <td className="mono" style={{ fontSize: 12 }}>{nextDue}</td>
                    <td style={{ fontSize: 12 }}>
                      {kmText(it.remKm) && <div>{kmText(it.remKm)}</div>}
                      {dayText(it.remDays) && <div style={{ color: 'var(--text-faint)' }}>{dayText(it.remDays)}</div>}
                      {it.remKm == null && it.remDays == null && '—'}
                    </td>
                    <td><span className={`badge ${meta.badge}`}>{meta.label}</span></td>
                    <td>
                      <div className="maintenance-tracker-actions">
                        <button className="row-btn" onClick={() => startWork(it)}>{jobLabel}</button>
                        <details className="maintenance-row-details">
                          <summary>Details</summary>
                          <dl>
                            {(it.last_done_date || it.last_done_odometer != null) && <>
                              <dt>Last done</dt><dd>{[it.last_done_date, it.last_done_odometer != null
                                ? `${Number(it.last_done_odometer).toLocaleString()} km` : null].filter(Boolean).join(' · ')}</dd>
                            </>}
                            {[[it.parts_needed, 'Parts'], [it.consumables_needed, 'Consumables'], [it.torque_spec, 'Torque'],
                              [it.diy_difficulty, 'Difficulty'], [it.notes, 'Notes']].filter(([value]) => value)
                              .map(([value, label]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                          </dl>
                          <div className="row-actions">
                            {history[0] && <button className="row-btn" onClick={() => navigate('/work-orders', { state: { openJob: history[0].id } })}>Last completed order</button>}
                            <button className="row-btn" onClick={() => { setSelected(it); setView('edit') }}>Edit</button>
                            {orders.length === 0 && (deleteConfirm === it.id ? <>
                              <button className="row-btn row-btn-danger" onClick={() => handleDelete(it.id)}>Confirm delete</button>
                              <button className="row-btn" onClick={() => setDeleteConfirm(null)}>Cancel</button>
                            </> : <button className="row-btn row-btn-danger" onClick={() => setDeleteConfirm(it.id)}>Delete</button>)}
                          </div>
                        </details>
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
