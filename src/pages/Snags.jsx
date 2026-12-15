import { useState, useEffect, useCallback, useMemo } from 'react'
import IpcDrawing from '../components/IpcDrawing'
import { openDrawing } from '../lib/ipc/drawingUrl'
import { useNavigate } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { supabase } from '../lib/supabase'
import { fetchAllRows } from '../lib/supabase/fetchAllRows'
import { filterByVehicleOptions } from '../lib/ipc/optionCodes'
import { formatGbp, formatKes, linkPriceSnapshots, priceSnapshotKey } from '../lib/priceOptions/snapshots'
import { buildAutodocOemUrl, manualPriceSnapshotRow } from '../lib/priceOptions/autodoc.mjs'
import { localToday } from '../lib/dates'
import { snagRowForSave, sortSnagsBySeverity } from '../lib/calc/snags'
import '../styles/snags.css'
import { jobToBuySummary } from '../lib/calc/toBuy'
import { listRunsForSnags } from '../lib/procedures/api'
import { queuedRunIds, readQueue, safeStorage } from '../lib/procedures/tickQueue'
import { loadSnagRuns, loadSnags, saveSnagRuns, saveSnags, withQueuedRuns } from '../lib/snagsCache'

const procStorage = safeStorage(typeof window !== 'undefined' ? window : undefined)
import {
  addSelectedIpcPart,
  collapseSupersededIpcParts,
  ipcBranchOptions,
  ipcDiagramOptions,
  ipcGroupOptions,
  rankIpcParts,
  selectedIpcPartIds,
} from '../lib/ipc/snagParts'
import { useSubView } from '../lib/useSubView'
import { RefChips } from '../components/RefText'
import { useRefIndex } from '../lib/useRefIndex'
import { faultsBySnag } from '../lib/knownFaults/model'

const SEVERITIES = ['Low', 'Medium', 'High', 'Critical']
const STATUSES = ['Open', 'In Progress', 'Resolved', "Won't Fix"]
const ACTIVE_STATUSES = ['Open', 'In Progress']


const SAFETY_IMPACTS = ['None', 'Cosmetic', 'Affects safety', 'Unsafe to drive']
const DRIVABILITY = ['None', 'Minor', 'Noticeable', 'Severe']
const SYSTEMS = ['Engine', 'Cooling', 'Fuel', 'Transmission', 'Brakes', 'Suspension', 'Steering', 'Electrical', 'HVAC', 'Body', 'Tyres', 'Exhaust', 'Other']
const CONDITIONS = ['Cold start', 'When hot', 'At idle', 'Under load', 'Accelerating', 'Braking', 'Cornering', 'Over bumps', 'In rain', 'Highway', 'Always']
const SAFETY_BADGE = { 'Unsafe to drive': 'badge-red', 'Affects safety': 'badge-amber' }
const SEVERITY_STAMP = { Critical: 'stamp-critical', High: 'stamp-high', Medium: 'stamp-medium', Low: 'stamp-low' }

// "3 wk", "18 mo", "6 yr" since a YYYY-MM-DD date.
function snagAge(dateStr, now = new Date()) {
  if (!dateStr) return ''
  const days = Math.floor((now - new Date(String(dateStr).slice(0, 10) + 'T00:00:00')) / 86400000)
  if (days < 14) return `${Math.max(days, 0)} d`
  if (days < 60) return `${Math.round(days / 7)} wk`
  if (days < 730) return `${Math.round(days / 30.4)} mo`
  return `${Math.floor(days / 365)} yr`
}
const SAFETY_CRITICAL = ['Affects safety', 'Unsafe to drive']

const EMPTY_FORM = {
  title: '',
  description: '',
  severity: 'Medium',
  status: 'Open',
  odometer_km: '',
  symptom: '',
  conditions: [],
  safety_impact: '',
  drivability_impact: '',
  suspected_system: '',
  root_cause: '',
  corrective_action: '',
  verification_method: '',
  is_recurring: false,
  resolved_at: '',
  resolution_note: '',
  notes: '',
}

function PriceOptionsPanel({ snagId, link, priceSnapshots, priceInputs, setPriceInput, onRefreshPrices, onSaveManualPrice, priceLoadingKey }) {
  const [notice, setNotice] = useState('')
  const [manualPrice, setManualPrice] = useState('')
  const [savingManual, setSavingManual] = useState(false)
  if (!snagId) {
    return <p className="page-sub" style={{ marginTop: 8 }}>Save the snag before pulling supplier prices.</p>
  }
  const key = priceSnapshotKey(snagId, link.ipc_part_id)
  const input = priceInputs[key] || { freightMethod: 'air', weightKg: 1 }
  const { latest, history } = linkPriceSnapshots(snagId, link.ipc_part_id, priceSnapshots)
  const loading = priceLoadingKey === key
  const partNumber = link.part?.part_number || link.ipc_parts?.part_number || ''
  const autodocUrl = partNumber ? buildAutodocOemUrl(partNumber) : ''
  const runCheck = async () => {
    setNotice('')
    const result = await onRefreshPrices({
      snagId,
      ipcPartId: link.ipc_part_id,
      freightMethod: input.freightMethod,
      weightKg: input.weightKg,
    })
    if (result?.message) setNotice(result.message)
  }
  const saveManual = async e => {
    e.preventDefault()
    if (!onSaveManualPrice) return
    setSavingManual(true)
    setNotice('')
    const result = await onSaveManualPrice({
      snagId,
      ipcPartId: link.ipc_part_id,
      partNumber,
      priceGbp: manualPrice,
      freightMethod: input.freightMethod,
      weightKg: input.weightKg,
    })
    setSavingManual(false)
    if (result?.error) setNotice(result.error)
    else setManualPrice('')
  }
  return (
    <div className="snag-price-panel">
      <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
        <select
          value={input.freightMethod}
          onChange={e => setPriceInput(key, { ...input, freightMethod: e.target.value })}
          title="UK to Kenya freight estimate"
        >
          <option value="air">UK air freight</option>
          <option value="sea">UK sea freight</option>
        </select>
        <input
          type="number"
          min="0.1"
          step="0.1"
          value={input.weightKg}
          onChange={e => setPriceInput(key, { ...input, weightKg: e.target.value })}
          title="Estimated parcel weight in kg"
          style={{ width: 90 }}
        />
        <button
          type="button"
          className="row-btn vehicle-tab-active"
          onClick={runCheck}
          disabled={loading}
          title="Try to read prices from Autodoc automatically"
        >
          {loading ? 'Checking...' : 'Check prices'}
        </button>
        {autodocUrl && (
          <a className="row-btn" href={autodocUrl} target="_blank" rel="noopener noreferrer"
            title={`Open Autodoc for ${partNumber}`}>
            Open Autodoc
          </a>
        )}
      </div>
      {notice && <p className="snag-price-notice" role="status">{notice}</p>}
      {onSaveManualPrice && (
        <form className="snag-price-manual" onSubmit={saveManual}>
          <label>
            <span>Autodoc price £</span>
            <input
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              value={manualPrice}
              onChange={e => setManualPrice(e.target.value)}
              placeholder="24.99"
              aria-label="Autodoc price in pounds"
            />
          </label>
          <button type="submit" className="row-btn" disabled={savingManual || !manualPrice}>
            {savingManual ? 'Saving...' : 'Save price'}
          </button>
          <span className="snag-price-hint">Adds {input.freightMethod === 'sea' ? 'sea' : 'air'} freight for {input.weightKg || 1} kg and converts to KES.</span>
        </form>
      )}
      {latest.length > 0 && (
        <div className="snag-price-options">
          {latest.map(snapshot => (
            <div key={snapshot.id} className="snag-price-option">
              <div>
                <strong>{snapshot.brand || 'Autodoc'}</strong>
                <div className="page-sub">{snapshot.product_title || snapshot.supplier_article_number || 'Autodoc option'}</div>
                {snapshot.supplier_article_number && <div className="page-sub">Article {snapshot.supplier_article_number}</div>}
              </div>
              <div className="snag-price-option-cost">
                <span>{formatGbp(snapshot.price)}</span>
                <strong>{formatKes(snapshot.landed_cost_kes)}</strong>
                {snapshot.product_url && (
                  <button type="button" className="row-btn" onClick={() => window.open(snapshot.product_url, '_blank', 'noopener')}>Open</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {history.length > 0 && (
        <details className="snag-price-history">
          <summary>Price history ({history.length})</summary>
          {history.map(snapshot => (
            <div key={`history-${snapshot.id}`} className="snag-price-history-row">
              <span>{snapshot.fetched_at ? new Date(snapshot.fetched_at).toLocaleDateString() : 'unknown date'}</span>
              <span>{snapshot.brand || 'Autodoc'}</span>
              <span>{formatGbp(snapshot.price)}</span>
              <strong>{formatKes(snapshot.landed_cost_kes)}</strong>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

export function snagPricePlanningLinks(snag) {
  return (snag?.snag_ipc_parts || [])
    .map(link => ({ ...link, part: link.ipc_parts || link.part || {} }))
    .filter(link => link.ipc_part_id && link.part?.part_number)
}

export function shouldShowIpcPickerResults({ hasIpcParts, selectedCount, pickerCollapsed }) {
  if (!hasIpcParts) return false
  return !pickerCollapsed || selectedCount === 0
}

function SnagForm({
  initial = EMPTY_FORM,
  onSave,
  onCancel,
  saving,
  lastOdometer,
  ipcParts = [],
  ipcLoading = false,
  priceSnapshots = [],
  onRefreshPrices,
  onSaveManualPrice,
  priceLoadingKey = '',
}) {
  const [form, setForm] = useState({ ...EMPTY_FORM, reported_at: localToday(), ...initial, conditions: initial.conditions || [] })
  const [selectedIpcParts, setSelectedIpcParts] = useState(initial.ipcParts || [])
  const [priceInputs, setPriceInputs] = useState({})
  const [ipcQuery, setIpcQuery] = useState('')
  const [ipcGroup, setIpcGroup] = useState('')
  const [ipcBranch, setIpcBranch] = useState('')
  const [ipcDiagram, setIpcDiagram] = useState('')
  const [smartIpcRank, setSmartIpcRank] = useState(true)
  const [ipcPickerCollapsed, setIpcPickerCollapsed] = useState(() => (initial.ipcParts || []).length > 0)
  const set = (field, value) => setForm(f => ({ ...f, [field]: value }))
  const toggleCondition = (c) => setForm(f => {
    const has = (f.conditions || []).includes(c)
    return { ...f, conditions: has ? f.conditions.filter(x => x !== c) : [...(f.conditions || []), c] }
  })
  const [showDiag, setShowDiag] = useState(() =>
    !!(initial.symptom || initial.safety_impact || initial.suspected_system || initial.root_cause ||
      initial.corrective_action || initial.verification_method || initial.is_recurring ||
      (initial.conditions && initial.conditions.length)))

  const selectedIpcIds = useMemo(() => selectedIpcPartIds(selectedIpcParts), [selectedIpcParts])
  const collapsedSourceIpcParts = useMemo(() => collapseSupersededIpcParts(ipcParts), [ipcParts])
  const ipcGroups = useMemo(() => ipcGroupOptions(collapsedSourceIpcParts), [collapsedSourceIpcParts])
  const ipcBranches = useMemo(() => ipcBranchOptions(collapsedSourceIpcParts), [collapsedSourceIpcParts])
  const ipcDiagrams = useMemo(() =>
    ipcDiagramOptions(collapsedSourceIpcParts, { group: ipcGroup, branch: ipcBranch }),
    [collapsedSourceIpcParts, ipcGroup, ipcBranch])
  const rankedIpcParts = useMemo(() =>
    rankIpcParts(collapsedSourceIpcParts, {
      query: ipcQuery,
      snagTitle: form.title,
      description: form.description,
      suspectedSystem: form.suspected_system,
      group: ipcGroup,
      branch: ipcBranch,
      diagramKey: ipcDiagram,
      useSmartContext: smartIpcRank,
    }).filter(part => !selectedIpcIds.includes(part.id)),
    [collapsedSourceIpcParts, ipcQuery, form.title, form.description, form.suspected_system, ipcGroup, ipcBranch, ipcDiagram, smartIpcRank, selectedIpcIds])
  const shownIpcParts = useMemo(() => rankedIpcParts.slice(0, 40), [rankedIpcParts])
  const useSnagTextSearch = () => {
    const seed = [form.title, form.suspected_system, form.description].filter(Boolean).join(' ')
    setIpcQuery(seed)
  }
  const clearIpcFilters = () => {
    setIpcQuery('')
    setIpcGroup('')
    setIpcBranch('')
    setIpcDiagram('')
    setSmartIpcRank(true)
    setIpcPickerCollapsed(false)
  }
  const setIpcQuantity = (ipcPartId, quantity) => setSelectedIpcParts(parts =>
    parts.map(link => link.ipc_part_id === ipcPartId ? { ...link, quantity_needed: quantity } : link))
  const removeIpcPart = (ipcPartId) => setSelectedIpcParts(parts =>
    parts.filter(link => link.ipc_part_id !== ipcPartId))
  const setPriceInput = (key, value) => setPriceInputs(current => ({ ...current, [key]: value }))
  const addIpcPartToSnag = (part) => {
    setSelectedIpcParts(parts => addSelectedIpcPart(parts, part))
    setIpcPickerCollapsed(true)
  }
  const showIpcPickerResults = shouldShowIpcPickerResults({
    hasIpcParts: ipcParts.length > 0,
    selectedCount: selectedIpcParts.length,
    pickerCollapsed: ipcPickerCollapsed,
  })

  const handleSubmit = (e) => { e.preventDefault(); onSave({ ...form, ipcParts: selectedIpcParts }) }

  return (
    <form onSubmit={handleSubmit} className="snag-form">
      <div className="form-row-2">
        <div className="form-group">
          <label>Reported *</label>
          <input type="date" value={form.reported_at}
            onChange={e => set('reported_at', e.target.value)} required />
        </div>
        <div className="form-group">
          <label>Odometer (km)</label>
          <input type="number" value={form.odometer_km}
            onChange={e => set('odometer_km', e.target.value)}
            placeholder={lastOdometer ? `Last: ${lastOdometer.toLocaleString()}` : 'optional'} />
        </div>
      </div>

      <div className="form-group">
        <label>Title *</label>
        <input value={form.title} onChange={e => set('title', e.target.value)}
          placeholder="e.g. Rough idle when cold" required />
      </div>

      <div className="form-row-2">
        <div className="form-group">
          <label>Severity</label>
          <select value={form.severity} onChange={e => set('severity', e.target.value)}>
            {SEVERITIES.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label>Status</label>
          <select value={form.status} onChange={e => set('status', e.target.value)}>
            {STATUSES.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>

      <div className="form-group">
        <label>Description</label>
        <textarea value={form.description} onChange={e => set('description', e.target.value)}
          placeholder="What's wrong — symptoms, when it happens..." rows={2}
          style={{ resize: 'vertical' }} />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row-actions" style={{ justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
          <div>
            <div className="card-label">IPC parts needed</div>
            <p className="page-sub" style={{ marginTop: 6 }}>
              {selectedIpcParts.length ? `${selectedIpcParts.length} selected` : 'Smart-ranked from this snag'}
            </p>
          </div>
          {ipcParts.length > 0 && (
            <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
              {selectedIpcParts.length > 0 && ipcPickerCollapsed && (
                <button type="button" className="row-btn" onClick={() => setIpcPickerCollapsed(false)}>Show picker</button>
              )}
              <button type="button" className="row-btn" onClick={clearIpcFilters}>Reset picker</button>
            </div>
          )}
        </div>
        {ipcLoading ? (
          <p className="page-sub" style={{ marginTop: 8 }}>Loading IPC parts...</p>
        ) : ipcParts.length === 0 ? (
          <p className="page-sub" style={{ marginTop: 8 }}>No IPC catalog is available for this vehicle yet.</p>
        ) : (
          <>
            <div className="form-row-2" style={{ marginTop: 10 }}>
              <div className="form-group">
                <label>Search IPC</label>
                <input value={ipcQuery} onChange={e => setIpcQuery(e.target.value)}
                  placeholder="windscreen glass, steering pump, engine mount..." />
              </div>
              <div className="form-group">
                <label>Branch</label>
                <select value={ipcBranch} onChange={e => { setIpcBranch(e.target.value); setIpcDiagram('') }}>
                  <option value="">All branches</option>
                  {ipcBranches.map(option => (
                    <option key={option.value} value={option.value}>{option.label} ({option.count})</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-row-2">
              <div className="form-group">
                <label>Group</label>
                <select value={ipcGroup} onChange={e => { setIpcGroup(e.target.value); setIpcDiagram('') }}>
                  <option value="">All groups</option>
                  {ipcGroups.map(option => (
                    <option key={option.value} value={option.value}>{option.label} ({option.count})</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Diagram</label>
                <select value={ipcDiagram} onChange={e => setIpcDiagram(e.target.value)}>
                  <option value="">All diagrams</option>
                  {ipcDiagrams.map(option => (
                    <option key={option.value} value={option.value}>{option.label} ({option.count})</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <label className="ipc-checkbox" style={{ margin: 0 }}>
                <input type="checkbox" checked={smartIpcRank} onChange={e => setSmartIpcRank(e.target.checked)} />
                Smart rank from snag
              </label>
              <button type="button" className="row-btn" onClick={useSnagTextSearch}
                disabled={!form.title && !form.description && !form.suspected_system}>
                Use snag text
              </button>
              <span className="badge">
                {rankedIpcParts.length} match{rankedIpcParts.length === 1 ? '' : 'es'}
              </span>
            </div>

            {selectedIpcParts.map(link => {
              const part = link.part || link.ipc_parts || {}
              return (
                <div key={link.ipc_part_id} className="snag-ipc-selected">
                  {part.diagram_image_url && (
                    <button
                      type="button"
                      className="snag-ipc-preview"
                      onClick={() => openDrawing(part.diagram_image_url)}
                      title="Open IPC diagram"
                    >
                      <IpcDrawing src={part.diagram_image_url} alt={`${part.diagram_title || part.part_number} diagram`} loading="lazy" />
                    </button>
                  )}
                  <div className="snag-ipc-selected-main">
                    <div style={{ minWidth: 0 }}>
                      <strong className="mono">{part.part_number}</strong>
                      {part.item_no && <span className="badge" style={{ marginLeft: 8 }}>Item {part.item_no}</span>}
                      <div style={{ color: 'var(--text-faint)', fontSize: 12 }}>
                        {[part.name, part.diagram_title].filter(Boolean).join(' - ')}
                      </div>
                      {part.superseded_numbers?.length > 0 && (
                        <div style={{ color: 'var(--text-faint)', fontSize: 11 }}>
                          Replaces older: {part.superseded_numbers.join(', ')}
                        </div>
                      )}
                    </div>
                    <div className="row-actions">
                      <input type="number" min="0.01" step="0.01" value={link.quantity_needed || 1}
                        onChange={e => setIpcQuantity(link.ipc_part_id, e.target.value)}
                        title="Quantity needed" style={{ width: 80 }} />
                      <button type="button" className="row-btn row-btn-danger" onClick={() => removeIpcPart(link.ipc_part_id)}>Remove</button>
                    </div>
                  </div>
                  <PriceOptionsPanel
                    snagId={initial.id}
                    link={link}
                    priceSnapshots={priceSnapshots}
                    priceInputs={priceInputs}
                    setPriceInput={setPriceInput}
                    onRefreshPrices={onRefreshPrices}
                    onSaveManualPrice={onSaveManualPrice}
                    priceLoadingKey={priceLoadingKey}
                  />
                </div>
              )
            })}

            {showIpcPickerResults && (shownIpcParts.length === 0 ? (
              <p className="page-sub">No matching IPC parts.</p>
            ) : (
              <div className="table-wrapper" style={{ marginTop: 10 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Part</th>
                      <th>Group</th>
                      <th>Diagram</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownIpcParts.map(part => (
                      <tr key={part.id}>
                        <td className="primary">
                          <div className="snag-ipc-part-cell">
                            {part.diagram_image_url && (
                              <button
                                type="button"
                                className="snag-ipc-thumb"
                                onClick={() => openDrawing(part.diagram_image_url)}
                                title="Open IPC diagram"
                              >
                                <IpcDrawing src={part.diagram_image_url} alt={`${part.diagram_title || part.part_number} diagram`} loading="lazy" />
                              </button>
                            )}
                            <div>
                              <span className="mono">{part.part_number}</span>
                              {part.item_no && <span className="badge" style={{ marginLeft: 8 }}>Item {part.item_no}</span>}
                            </div>
                          </div>
                          <div style={{ color: 'var(--text-faint)', fontSize: 11 }}>{part.name}</div>
                          <div style={{ color: 'var(--text-faint)', fontSize: 11 }}>
                            {[part.catalog_group && `Group ${part.catalog_group}/${part.subgroup || '-'}`, part.diagram_title].filter(Boolean).join(' - ')}
                          </div>
                          {part.replacement_numbers && (
                            <div style={{ color: 'var(--text-faint)', fontSize: 11 }}>Superseded by: {part.replacement_numbers}</div>
                          )}
                          {part.superseded_numbers?.length > 0 && (
                            <div style={{ color: 'var(--text-faint)', fontSize: 11 }}>Replaces older: {part.superseded_numbers.join(', ')}</div>
                          )}
                        </td>
                        <td className="mono">{[part.catalog_group, part.subgroup].filter(Boolean).join('/') || '—'}</td>
                        <td>
                          {part.diagram_title || '—'}
                          {part.usage && <div style={{ color: 'var(--text-faint)', fontSize: 11 }}>{part.usage}</div>}
                        </td>
                        <td>
                          <button type="button" className="row-btn vehicle-tab-active"
                            onClick={() => addIpcPartToSnag(part)}>
                            Add part
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </>
        )}
      </div>

      <button type="button" className="row-btn" style={{ marginBottom: 12 }} onClick={() => setShowDiag(s => !s)}>
        {showDiag ? '▾' : '▸'} Diagnosis &amp; rectification
      </button>

      {showDiag && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="form-group">
            <label>Symptom</label>
            <input value={form.symptom || ''} onChange={e => set('symptom', e.target.value)}
              placeholder="e.g. Misfire / rough running, stalls" />
          </div>

          <div className="form-group">
            <label>Conditions (when it happens)</label>
            <div className="row-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
              {CONDITIONS.map(c => (
                <button type="button" key={c}
                  className={`row-btn ${(form.conditions || []).includes(c) ? 'vehicle-tab-active' : ''}`}
                  onClick={() => toggleCondition(c)}>
                  {(form.conditions || []).includes(c) ? '✓ ' : ''}{c}
                </button>
              ))}
            </div>
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label>Suspected system</label>
              <select value={form.suspected_system || ''} onChange={e => set('suspected_system', e.target.value)}>
                <option value="">—</option>
                {SYSTEMS.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Safety impact</label>
              <select value={form.safety_impact || ''} onChange={e => set('safety_impact', e.target.value)}>
                <option value="">—</option>
                {SAFETY_IMPACTS.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label>Drivability impact</label>
              <select value={form.drivability_impact || ''} onChange={e => set('drivability_impact', e.target.value)}>
                <option value="">—</option>
                {DRIVABILITY.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 24 }}>
              <input type="checkbox" id="is_recurring" checked={!!form.is_recurring}
                onChange={e => set('is_recurring', e.target.checked)} style={{ width: 'auto' }} />
              <label htmlFor="is_recurring" style={{ margin: 0 }}>Recurring issue (has come back before)</label>
            </div>
          </div>

          <div className="form-group">
            <label>Root cause</label>
            <textarea value={form.root_cause || ''} onChange={e => set('root_cause', e.target.value)}
              placeholder="What actually caused it..." rows={2} style={{ resize: 'vertical' }} />
          </div>
          <div className="form-group">
            <label>Corrective action</label>
            <textarea value={form.corrective_action || ''} onChange={e => set('corrective_action', e.target.value)}
              placeholder="What was done to fix it..." rows={2} style={{ resize: 'vertical' }} />
          </div>
          <div className="form-group">
            <label>Verification method</label>
            <input value={form.verification_method || ''} onChange={e => set('verification_method', e.target.value)}
              placeholder="How you confirmed it's fixed (test drive, re-scan...)" />
          </div>
        </div>
      )}

      <div className="form-row-2">
        <div className="form-group">
          <label>Resolved Date</label>
          <input type="date" value={form.resolved_at}
            onChange={e => set('resolved_at', e.target.value)} />
        </div>
      </div>

      <div className="form-group">
        <label>Resolution Note</label>
        <textarea value={form.resolution_note} onChange={e => set('resolution_note', e.target.value)}
          placeholder="How it was fixed (or why you're leaving it)..." rows={2}
          style={{ resize: 'vertical' }} />
      </div>

      <div className="form-group">
        <label>Notes</label>
        <textarea value={form.notes} onChange={e => set('notes', e.target.value)}
          placeholder="Any other notes..." rows={2} style={{ resize: 'vertical' }} />
      </div>

      <div className="form-actions">
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="btn-primary"
          style={{ width: 'auto', padding: '10px 28px' }} disabled={saving}>
          {saving ? 'Saving...' : 'Save Snag'}
        </button>
      </div>
    </form>
  )
}

export default function Snags() {
  const { activeVehicle } = useVehicle()
  const refIndex = useRefIndex(activeVehicle?.id)
  const navigate = useNavigate()
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useSubView('list')   // list | add | edit
  const [selected, setSelected] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [listError, setListError] = useState(null) // list-view actions (delete / mark done)
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [fixing, setFixing] = useState(null) // { id, date } while choosing the fixed date
  const [ipcParts, setIpcParts] = useState([])
  const [ipcLoading, setIpcLoading] = useState(false)
  const [priceSnapshots, setPriceSnapshots] = useState([])
  const [priceLoadingKey, setPriceLoadingKey] = useState('')
  const [priceInputs, setPriceInputs] = useState({})
  const activeOptionCodes = activeVehicle?.option_codes
  const activeAbsentCodes = activeVehicle?.option_codes_absent
  // Picker hides only lines that definitely don't fit this car; "not sure" codes keep their lines.
  const applicableIpcParts = useMemo(() =>
    filterByVehicleOptions(ipcParts, { option_codes: activeOptionCodes, option_codes_absent: activeAbsentCodes }),
    [ipcParts, activeOptionCodes, activeAbsentCodes])

  const [offlineCopy, setOfflineCopy] = useState(false)
  const [loadError, setLoadError] = useState(null)

  const [runsBySnag, setRunsBySnag] = useState({})
  const [faultsForSnag, setFaultsForSnag] = useState({})
  // Include runs with ticks still waiting on this phone (e.g. started after the list was saved).
  const runsShown = useMemo(() => withQueuedRuns(runsBySnag, procStorage, queuedRunIds(procStorage)), [runsBySnag])

  const fetchLogs = useCallback(async () => {
    if (!activeVehicle) return
    // Paint the copy saved on this phone straight away; with no signal the server
    // request below only fails after supabase-js has retried for several seconds.
    const cached = loadSnags(procStorage, activeVehicle.id)
    if (cached) {
      setLogs(cached)
      setRunsBySnag(loadSnagRuns(procStorage, activeVehicle.id) || {})
      setLoading(false)
    } else {
      setLoading(true)
    }
    try {
      const { data, error } = await supabase
        .from('snags')
        .select('*, work_orders(id, status, work_order_parts(*)), snag_ipc_parts(*, ipc_parts(id, diagram_id, branch, catalog_group, group_name, subgroup, diagram_title, item_no, part_number, replacement_numbers, quantity, name, usage, remarks, source_url, diagram_image_url, price_url))')
        .eq('vehicle_id', activeVehicle.id)
        .order('reported_at', { ascending: false })
      if (error) throw error
      const rows = data || []
      setLogs(rows)
      setOfflineCopy(false)
      setLoadError(null)
      saveSnags(procStorage, activeVehicle.id, rows)
      const snagIds = rows.map(row => row.id).filter(Boolean)
      if (snagIds.length > 0) {
        const { data: snapshotRows } = await supabase
          .from('part_price_snapshots')
          .select('*')
          .in('snag_id', snagIds)
          .order('fetched_at', { ascending: false })
        setPriceSnapshots(snapshotRows || [])
      } else {
        setPriceSnapshots([])
      }
    } catch (e) {
      // No signal (or the server failed): keep showing the copy saved on this device.
      if (cached) { setOfflineCopy(true); setLoadError(null) }
      else setLoadError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [activeVehicle])

  useEffect(() => { fetchLogs() }, [fetchLogs])

  // Known faults (other owners' reports) linked to these snags. Optional: no chip if it fails.
  useEffect(() => {
    if (!activeVehicle?.id) return
    let cancelled = false
    supabase.from('known_faults').select('id, title, status, confidence, snag_id')
      .eq('vehicle_id', activeVehicle.id).not('snag_id', 'is', null)
      .then(({ data, error }) => { if (!cancelled) setFaultsForSnag(error ? {} : faultsBySnag(data)) })
    return () => { cancelled = true }
  }, [activeVehicle?.id])

  useEffect(() => {
    const ids = logs.map(l => l.id).filter(Boolean)
    // Nothing loaded yet (or no snags): don't overwrite the saved copy with an empty one.
    if (ids.length === 0) return
    let cancelled = false
    const vehicleId = activeVehicle?.id
    listRunsForSnags(ids).then(({ data, error }) => {
      if (cancelled) return
      if (error) {
        const cached = loadSnagRuns(procStorage, vehicleId)
        if (cached) { setRunsBySnag(cached); return }
        setListError(`Could not load procedure runs: ${error.message || error}`)
        return
      }
      const map = {}
      for (const r of data || []) (map[r.snag_id] ||= []).push(r)
      setRunsBySnag(map)
      saveSnagRuns(procStorage, vehicleId, map)
    })
    return () => { cancelled = true }
  }, [logs, activeVehicle?.id])

  const fetchIpcParts = useCallback(async () => {
    if (!activeVehicle) return
    setIpcLoading(true)
    setIpcParts([])
    const { data: catalog, error: catalogError } = await supabase
      .from('ipc_catalogs')
      .select('id')
      .eq('vehicle_id', activeVehicle.id)
      .maybeSingle()
    if (catalogError || !catalog) {
      setIpcLoading(false)
      return
    }
    const { data, error } = await fetchAllRows(() => supabase
      .from('ipc_parts')
      .select('id, diagram_id, branch, catalog_group, group_name, subgroup, diagram_title, item_no, part_number, replacement_numbers, quantity, name, usage, remarks, source_url, diagram_image_url, price_url')
      .eq('catalog_id', catalog.id)
      .order('part_number')
      .order('id'))
    if (error) {
      setIpcParts([])
      setIpcLoading(false)
      return
    }
    setIpcParts(data || [])
    setIpcLoading(false)
  }, [activeVehicle])

  useEffect(() => { fetchIpcParts() }, [fetchIpcParts])

  const clean = (form) => snagRowForSave(form, activeVehicle.id)

  const syncIpcParts = async (snagId, links = []) => {
    const { error: deleteError } = await supabase.from('snag_ipc_parts').delete().eq('snag_id', snagId)
    if (deleteError) return deleteError
    const rows = links.map(link => ({
      snag_id: snagId,
      ipc_part_id: link.ipc_part_id,
      quantity_needed: Number(link.quantity_needed || 1),
      note: link.note || null,
    }))
    if (rows.length === 0) return null
    const { error: insertError } = await supabase.from('snag_ipc_parts').insert(rows)
    return insertError
  }

  const handleAdd = async (form) => {
    setSaving(true); setError(null)
    const { data, error } = await supabase.from('snags').insert([clean(form)]).select('id').single()
    if (error) { setError(error.message); setSaving(false); return }
    const linkError = await syncIpcParts(data.id, form.ipcParts)
    if (linkError) { setError(linkError.message); setSaving(false); return }
    await fetchLogs(); setSaving(false); setView('list')
  }

  const handleEdit = async (form) => {
    setSaving(true); setError(null)
    const { error } = await supabase.from('snags').update(clean(form)).eq('id', selected.id)
    if (error) { setError(error.message); setSaving(false); return }
    const linkError = await syncIpcParts(selected.id, form.ipcParts)
    if (linkError) { setError(linkError.message); setSaving(false); return }
    await fetchLogs(); setSaving(false); setView('list')
  }

  const handleDelete = async (id) => {
    setListError(null)
    const { error: e } = await supabase.from('snags').delete().eq('id', id)
    setDeleteConfirm(null)
    if (e) setListError('Could not delete snag: ' + e.message)
    await fetchLogs()
  }

  const handleMarkFixed = async (snag, date) => {
    const resolvedAt = date || snag.resolved_at || localToday()
    setListError(null)
    const { error: e } = await supabase.from('snags')
      .update({ status: 'Resolved', resolved_at: resolvedAt })
      .eq('id', snag.id)
    setFixing(null)
    if (e) setListError('Could not mark snag fixed: ' + e.message)
    await fetchLogs()
  }

  const refreshIpcPartPrices = async ({ snagId, ipcPartId, freightMethod = 'air', weightKg = 1 }) => {
    const key = priceSnapshotKey(snagId, ipcPartId)
    setPriceLoadingKey(key)
    setError(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/api/part-price-options', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({ snagId, ipcPartId, freightMethod, weightKg }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Could not check prices')
      const found = body.snapshots || []
      setPriceSnapshots(current => [...found, ...current])
      if (!found.length) return { message: body.message || 'Autodoc showed no prices. Open Autodoc and type the price you see.' }
      return { message: '' }
    } catch (err) {
      return { message: `${err.message}. Open Autodoc and type the price you see.` }
    } finally {
      setPriceLoadingKey('')
    }
  }
  const saveManualIpcPartPrice = async ({ snagId, ipcPartId, partNumber, priceGbp, freightMethod = 'air', weightKg = 1 }) => {
    try {
      const row = manualPriceSnapshotRow({ snagId, ipcPartId, partNumber, priceGbp, weightKg, method: freightMethod })
      const { data, error: insertError } = await supabase
        .from('part_price_snapshots')
        .insert(row)
        .select('*')
      if (insertError) throw new Error(insertError.message)
      setPriceSnapshots(current => [...(data || []), ...current])
      return {}
    } catch (err) {
      return { error: err.message }
    }
  }
  const setPriceInput = (key, value) => setPriceInputs(current => ({ ...current, [key]: value }))

  const openCount = logs.filter(s => ACTIVE_STATUSES.includes(s.status)).length
  const needsAttention = logs.filter(s =>
    ACTIVE_STATUSES.includes(s.status) && (s.severity === 'High' || s.severity === 'Critical')).length
  const resolvedCount = logs.filter(s => s.status === 'Resolved').length
  const safetyCritical = logs.filter(s =>
    ACTIVE_STATUSES.includes(s.status) && SAFETY_CRITICAL.includes(s.safety_impact)).length
  const currentOdo = logs.reduce((max, l) => Math.max(max, Number(l.odometer_km || 0)), 0)
  const lastOdometer = currentOdo || null

  if (!activeVehicle) return (
    <div className="page">
      <div className="page-header"><h2>Snags</h2></div>
      <div className="placeholder-card"><span>⚠️</span><p>Select a vehicle to view snags</p></div>
    </div>
  )

  if (view === 'add') return (
    <div className="page">
      <div className="page-header">
        <h2>Log Snag</h2>
        <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}</p>
      </div>
      {error && <div className="form-error">{error}</div>}
      <SnagForm
        onSave={handleAdd}
        onCancel={() => setView('list')}
        saving={saving}
        lastOdometer={lastOdometer}
        ipcParts={applicableIpcParts}
        ipcLoading={ipcLoading}
        priceSnapshots={priceSnapshots}
        onRefreshPrices={refreshIpcPartPrices}
        onSaveManualPrice={saveManualIpcPartPrice}
        priceLoadingKey={priceLoadingKey}
      />
    </div>
  )

  if (view === 'edit' && selected) return (
    <div className="page">
      <div className="page-header">
        <h2>Edit Snag</h2>
        <p className="page-sub">{selected.title}</p>
      </div>
      {error && <div className="form-error">{error}</div>}
      <SnagForm
        initial={{
          ...selected,
          reported_at: selected.reported_at?.split('T')[0] || selected.reported_at,
          resolved_at: selected.resolved_at?.split('T')[0] || selected.resolved_at || '',
          conditions: selected.conditions || [],
          is_recurring: selected.is_recurring ?? false,
          ipcParts: (selected.snag_ipc_parts || []).map(link => ({ ...link, part: link.ipc_parts })),
        }}
        onSave={handleEdit}
        onCancel={() => setView('list')}
        saving={saving}
        lastOdometer={lastOdometer}
        ipcParts={applicableIpcParts}
        ipcLoading={ipcLoading}
        priceSnapshots={priceSnapshots}
        onRefreshPrices={refreshIpcPartPrices}
        onSaveManualPrice={saveManualIpcPartPrice}
        priceLoadingKey={priceLoadingKey}
      />
    </div>
  )

  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h2>Snags</h2>
          <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}</p>
        </div>
        <button className="btn-primary snag-log-btn" onClick={() => setView('add')}>
          + Log snag
        </button>
      </div>
      {listError && <div className="form-error">{listError}</div>}

      {logs.length > 0 && (
        <div className="fuel-stats-grid snag-stats">
          <div className="card">
            <div className="card-label">Open</div>
            <div className="card-value">{openCount}</div>
            <div className="card-sub">unresolved snags</div>
          </div>
          <div className="card">
            <div className="card-label">Needs Attention</div>
            <div className="card-value" style={{ color: needsAttention ? 'var(--danger-strong)' : undefined }}>{needsAttention}</div>
            <div className="card-sub">High / Critical &amp; open</div>
          </div>
          <div className="card">
            <div className="card-label">Safety-critical</div>
            <div className="card-value" style={{ color: safetyCritical ? 'var(--danger-strong)' : undefined }}>{safetyCritical}</div>
            <div className="card-sub">classified · {logs.filter(s=>ACTIVE_STATUSES.includes(s.status) && !s.safety_impact).length} unassessed</div>
          </div>
          <div className="card">
            <div className="card-label">Resolved</div>
            <div className="card-value">{resolvedCount}</div>
            <div className="card-sub">fixed</div>
          </div>
          <div className="card">
            <div className="card-label">Total</div>
            <div className="card-value">{logs.length}</div>
            <div className="card-sub">all snags</div>
          </div>
        </div>
      )}

      {offlineCopy && <div className="proc-warning">No signal — showing the copy saved on this phone.</div>}
      {loading ? (
        <div className="placeholder-card"><p>Loading...</p></div>
      ) : loadError ? (
        <div className="form-error">Could not load snags: {loadError}. <button type="button" className="row-btn" onClick={fetchLogs}>Try again</button></div>
      ) : logs.length === 0 ? (
        <div className="placeholder-card">
          <span>⚠️</span>
          <p>No snags logged yet — log your first issue</p>
        </div>
      ) : (
        <>
        <div className="snag-board-heading"><h3>Job board</h3><span aria-hidden="true" /><small>{openCount} open · {resolvedCount} fixed</small></div>
        <div className="snag-board">
          {[...sortSnagsBySeverity(logs.filter(l => ACTIVE_STATUSES.includes(l.status))), ...logs.filter(l => !ACTIVE_STATUSES.includes(l.status))].map(log => {
            const active = ACTIVE_STATUSES.includes(log.status)
            const urgent = active && ['High', 'Critical'].includes(log.severity)
            return (
            <article key={log.id} className={`job-card snag-card${active ? '' : ' snag-card-closed'}`}>
              <span className={`stamp ${active ? (SEVERITY_STAMP[log.severity] || 'stamp-low') : 'stamp-done'}`}>
                {urgent && <i className="warn-dot pulse" />}
                {active ? (log.severity === 'Medium' ? 'Med' : log.severity || 'Snag') : log.status === 'Resolved' ? 'Fixed' : log.status}
              </span>
              <div className="job-card-body">
                <div className="snag-card-head">
                  <h4 className="job-card-title">
                    {log.title} {log.is_recurring && <span title="Recurring issue" className="snag-recurring">↻</span>}
                  </h4>
                  <span className="snag-age">{snagAge(log.reported_at)}</span>
                </div>
                <div className="job-card-meta">
                  {[log.status, `reported ${log.reported_at}`, log.odometer_km ? `${Number(log.odometer_km).toLocaleString()} km` : null,
                    log.resolved_at ? `resolved ${log.resolved_at}` : null].filter(Boolean).join(' · ')}
                </div>
                <RefChips text={[log.description, log.notes].filter(Boolean).join('\n')} index={refIndex} from={`snag “${log.title}”`} />
                {active && jobToBuySummary(log.work_orders) && (
                  <div className="job-card-meta job-card-tobuy">{jobToBuySummary(log.work_orders)}</div>
                )}
                {(log.suspected_system || (log.conditions && log.conditions.length > 0)) && (
                  <div className="job-card-meta">
                    {[log.suspected_system, (log.conditions || []).join(', ')].filter(Boolean).join(' · ')}
                  </div>
                )}
                {SAFETY_BADGE[log.safety_impact] && (
                  <div><span className={`badge ${SAFETY_BADGE[log.safety_impact]}`}>{log.safety_impact}</span></div>
                )}
                {(runsShown[log.id] || []).map(r => {
                  const steps = r.procedure_run_steps || []
                  const ticked = steps.filter(s => s.done_at || s.skipped).length
                  const waiting = readQueue(procStorage, r.id).length
                  return (
                    <div key={r.id} style={{ marginTop: 3 }}>
                      <button className="row-btn" onClick={() => navigate(`/procedures/run/${r.id}`)}>
                        📘 {r.procedures?.title || 'Procedure'} {ticked}/{steps.length}{r.status === 'done' ? ' ✓' : ''}{waiting ? ` · ⏳ ${waiting} on this phone` : ''}
                      </button>
                    </div>
                  )
                })}
                {(faultsForSnag[log.id] || []).length > 0 && (
                  <div className="row-actions" style={{ flexWrap: 'wrap', marginTop: 3 }}>
                    {faultsForSnag[log.id].map(f => (
                      <button key={f.id} className="row-btn kf-snag-chip" title="Known fault other owners report"
                        onClick={() => navigate('/known-faults', { state: { openFault: f.id } })}>
                        ⚑ {f.title} · {f.status}
                      </button>
                    ))}
                  </div>
                )}
                {(log.snag_ipc_parts || []).length > 0 && (
                  <div className="job-card-meta mono">
                    IPC: {(log.snag_ipc_parts || []).map(link => {
                      const part = link.ipc_parts || {}
                      return `${part.part_number}${link.quantity_needed ? ` x${Number(link.quantity_needed).toLocaleString()}` : ''}`
                    }).join(', ')}
                  </div>
                )}
                {snagPricePlanningLinks(log).length > 0 && (
                  <div className="snag-list-price-planner">
                    {snagPricePlanningLinks(log).map(link => (
                      <div key={`${log.id}-${link.ipc_part_id}`} className="snag-list-price-item">
                        <div className="snag-list-price-title">
                          <strong className="mono">{link.part.part_number}</strong>
                          <span>{link.part.name || 'IPC part'}</span>
                        </div>
                        <PriceOptionsPanel
                          snagId={log.id}
                          link={link}
                          priceSnapshots={priceSnapshots}
                          priceInputs={priceInputs}
                          setPriceInput={setPriceInput}
                          onRefreshPrices={refreshIpcPartPrices}
                          onSaveManualPrice={saveManualIpcPartPrice}
                          priceLoadingKey={priceLoadingKey}
                        />
                      </div>
                    ))}
                  </div>
                )}
                <div className="row-actions snag-actions">
                  {active && fixing?.id === log.id ? (
                    <span className="snag-fix-date">
                      <label>
                        Fixed on
                        <input type="date" value={fixing.date} max={localToday()}
                          min={log.reported_at ? String(log.reported_at).split('T')[0] : undefined}
                          onChange={e => setFixing({ id: log.id, date: e.target.value })} />
                      </label>
                      <button className="row-btn snag-fix-btn" disabled={!fixing.date} onClick={() => handleMarkFixed(log, fixing.date)}>Save</button>
                      <button className="row-btn" onClick={() => setFixing(null)}>Cancel</button>
                    </span>
                  ) : active && (
                    <button className="row-btn snag-fix-btn" onClick={() => setFixing({ id: log.id, date: localToday() })}>Mark fixed</button>
                  )}
                  {active && (
                    <button className="row-btn" onClick={() => navigate('/work-orders', {
                      state: {
                        newFromSnag: {
                          id: log.id,
                          title: log.title,
                          ipcParts: log.snag_ipc_parts || [],
                        },
                      },
                    })}>→ Job</button>
                  )}
                  {active && (
                    <button className="row-btn" onClick={() => navigate('/procedures', {
                      state: { startForSnag: { id: log.id, title: log.title, workOrderId: log.work_order_id || null, vehicleId: log.vehicle_id } },
                    })}>→ Procedure</button>
                  )}
                  <button className="row-btn" onClick={() => { setSelected(log); setView('edit') }}>Edit</button>
                  {deleteConfirm === log.id ? (
                    <>
                      <button className="row-btn row-btn-danger" onClick={() => handleDelete(log.id)}>Confirm</button>
                      <button className="row-btn" onClick={() => setDeleteConfirm(null)}>Cancel</button>
                    </>
                  ) : (
                    <button className="row-btn row-btn-danger" onClick={() => setDeleteConfirm(log.id)}>Delete</button>
                  )}
                </div>
              </div>
            </article>
            )
          })}
        </div>
        </>
      )}
    </div>
  )
}
