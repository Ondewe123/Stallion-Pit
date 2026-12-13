import React, { useEffect, useMemo, useRef, useState } from 'react'
import IpcDrawing from '../components/IpcDrawing'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { canGoBack, useBack } from '../lib/useSubView'
import { parseNumList } from '../lib/manualRefs'
import '../styles/refs.css'
import { supabase } from '../lib/supabase'
import { filterParts, groupOptions, sortIpcParts } from '../lib/ipc/search'
import { sortByVehicleOptions } from '../lib/ipc/optionCodes'
import { isCurrentVehicleRequest, scopeVehicleLoad } from '../lib/ipc/vehicleScope'
import { fetchAllRows } from '../lib/supabase/fetchAllRows'
import { localToday } from '../lib/dates'
import { partInput, toJobPartRow, toWantedPartRow } from '../lib/calc/addPart'
import { buildSnagIpcPartLinks } from '../lib/ipc/snagParts'
import { branchLabel, buildDiagramTree, diagramTitle, pathToDiagram } from '../lib/ipc/tree'

const copyText = async (text) => {
  try { await navigator.clipboard.writeText(text) } catch { /* non-fatal */ }
}

export function buildSnagIpcPartLink(part, snagId) {
  if (!part?.id || !snagId) return null
  return {
    snag_id: snagId,
    ipc_part_id: part.id,
    quantity_needed: 1,
  }
}

const today = localToday

export function buildSnagFromIpcPart(part, vehicleId, reportedAt = today()) {
  if (!part?.part_number || !vehicleId) return null
  const group = [part.catalog_group, part.subgroup].filter(Boolean).join('/')
  const context = [
    `IPC part ${part.part_number}`,
    group && `Group ${group}`,
    part.diagram_title,
  ].filter(Boolean).join(' - ')
  return {
    vehicle_id: vehicleId,
    reported_at: reportedAt,
    title: `Replace ${part.name || part.part_number}`,
    description: context,
    severity: 'Medium',
    status: 'Open',
  }
}

export function filterVisibleDiagrams(diagrams, { group = '', branch = '', hideEmptyDiagrams = false } = {}) {
  return (diagrams || []).filter(d =>
    (!group || d.catalog_group === group) &&
    (!branch || d.branch === branch) &&
    (!hideEmptyDiagrams || Number(d.part_count || 0) > 0)
  )
}

export function diagramSublevelOptions(diagrams) {
  return (diagrams || [])
    .map(d => ({
      value: d.id,
      label: [d.catalog_group, d.subgroup].filter(Boolean).join('/') + (d.diagram_title ? ` - ${d.diagram_title}` : ''),
      count: Number(d.part_count || 0),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
}

export function buildPartFilterState({ query = '', selectedDiagramId = '', group = '', branch = '' } = {}) {
  return {
    query,
    diagramId: selectedDiagramId,
    group,
    branch,
  }
}

export default function Ipc() {
  const { activeVehicle } = useVehicle()
  const activeVehicleId = activeVehicle?.id || ''
  const latestVehicleId = useRef(activeVehicleId)
  latestVehicleId.current = activeVehicleId
  const [catalog, setCatalog] = useState(null)
  const [loadedVehicleId, setLoadedVehicleId] = useState('')
  const [diagrams, setDiagrams] = useState([])
  const [parts, setParts] = useState([])
  const [selectedDiagramId, setSelectedDiagramId] = useState('')
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [branch, setBranch] = useState('')
  const [hideEmptyDiagrams, setHideEmptyDiagrams] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [errorVehicleId, setErrorVehicleId] = useState('')
  const [snags, setSnags] = useState([])
  const [snagsLoading, setSnagsLoading] = useState(false)
  const [assignSelections, setAssignSelections] = useState({})
  const [assigningPartId, setAssigningPartId] = useState('')
  const [creatingPartId, setCreatingPartId] = useState('')
  const [assignMessage, setAssignMessage] = useState(null)
  const [openJobs, setOpenJobs] = useState([])
  const [buyTargets, setBuyTargets] = useState({})   // part id -> 'wanted' | work order id
  const [addingPartId, setAddingPartId] = useState('')
  const [ticked, setTicked] = useState(() => new Set())   // part ids ticked for a batch action
  const [batchSnagId, setBatchSnagId] = useState('')
  const [batchAttaching, setBatchAttaching] = useState(false)
  const [openNodes, setOpenNodes] = useState({})   // branch or group key -> open?
  const detailRef = useRef(null)
  // Direct link to one diagram, e.g. /ipc?d=47-060&items=5,38 (from a manual reference in a plan).
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const goBack = useBack('/ipc')
  const linkD = searchParams.get('d') || ''
  const [linkGroup = '', linkSub = ''] = linkD.split('-')
  const linkItems = useMemo(() => new Set(parseNumList(searchParams.get('items') || '')), [searchParams])
  const refFrom = location.state?.refFrom || null
  const [linkResult, setLinkResult] = useState(null)   // { d, found } once the linked diagram was looked up

  useEffect(() => {
    let cancelled = false
    const vehicleId = activeVehicleId
    const isCurrent = () => isCurrentVehicleRequest(latestVehicleId.current, vehicleId, cancelled)

    const fetchData = async () => {
      if (!vehicleId) {
        setLoading(false)
        setLoadedVehicleId('')
        setErrorVehicleId('')
        return
      }

      setLoading(true)
      setError(null)
      setErrorVehicleId('')
      setCatalog(null)
      setLoadedVehicleId('')
      setDiagrams([])
      setParts([])
      setSelectedDiagramId('')
      setTicked(new Set())
      setBatchSnagId('')

      const { data: cat, error: catErr } = await supabase
        .from('ipc_catalogs').select('*').eq('vehicle_id', vehicleId).maybeSingle()
      if (!isCurrent()) return
      if (catErr) {
        setError(catErr.message)
        setErrorVehicleId(vehicleId)
        setLoading(false)
        return
      }
      if (!cat) {
        setLoading(false)
        return
      }

      const [{ data: diagramRows, error: diagramErr }, { data: partRows, error: partErr }] = await Promise.all([
        fetchAllRows(() => supabase
          .from('ipc_diagrams')
          .select('*')
          .eq('catalog_id', cat.id)
          .order('catalog_group')
          .order('subgroup')
          .order('id')),
        fetchAllRows(() => supabase
          .from('ipc_parts')
          .select('*')
          .eq('catalog_id', cat.id)
          .order('catalog_group')
          .order('subgroup')
          .order('item_no')
          .order('id')),
      ])
      if (!isCurrent()) return
      if (diagramErr || partErr) {
        setError(diagramErr?.message || partErr?.message)
        setErrorVehicleId(vehicleId)
        setLoading(false)
        return
      }
      setCatalog(cat)
      setLoadedVehicleId(vehicleId)
      setDiagrams(diagramRows || [])
      setParts(partRows || [])
      // A direct link (/ipc?d=47-060) opens on that diagram instead of the first one.
      const linked = new URLSearchParams(window.location.search).get('d')
      const [lg, ls] = (linked || '').split('-')
      const hit = linked ? (diagramRows || []).find(d => String(d.catalog_group) === lg && String(d.subgroup) === ls) : null
      setLinkResult(linked ? { d: linked, found: Boolean(hit) } : null)
      setSelectedDiagramId(hit?.id || diagramRows?.[0]?.id || '')
      setLoading(false)
    }

    fetchData()
    return () => { cancelled = true }
  }, [activeVehicleId])

  useEffect(() => {
    let cancelled = false
    const fetchSnags = async () => {
      if (!activeVehicleId) {
        setSnags([])
        return
      }
      setSnagsLoading(true)
      const { data, error: snagError } = await supabase
        .from('snags')
        .select('id, title, status, severity, reported_at')
        .eq('vehicle_id', activeVehicleId)
        .order('reported_at', { ascending: false })
      if (cancelled) return
      setSnags(snagError ? [] : data || [])
      setSnagsLoading(false)
    }
    fetchSnags()
    return () => { cancelled = true }
  }, [activeVehicleId])

  // open jobs for this car, offered as "Add to" targets beside each part
  useEffect(() => {
    let cancelled = false
    if (!activeVehicleId) return
    ;(async () => {
      const { data } = await supabase.from('work_orders').select('id, title').eq('vehicle_id', activeVehicleId)
        .in('status', ['Open', 'In Progress']).order('opened_at', { ascending: false })
      if (!cancelled) setOpenJobs(data || [])
    })()
    return () => { cancelled = true }
  }, [activeVehicleId])

  const addPartToBuy = async (part) => {
    const target = buyTargets[part.id] || 'wanted'
    const input = partInput({ ipcPart: part })
    setAddingPartId(part.id)
    setAssignMessage(null)
    const { error: addError } = target === 'wanted'
      ? await supabase.from('parts').insert([toWantedPartRow(input, activeVehicleId, localToday())])
      : await supabase.from('work_order_parts').insert([toJobPartRow(input, target)])
    setAddingPartId('')
    if (addError) {
      setAssignMessage({ type: 'error', text: addError.message })
      return
    }
    const where = target === 'wanted' ? 'the wish list' : `job "${openJobs.find(j => j.id === target)?.title || ''}"`
    setAssignMessage({ type: 'success', text: `Added ${input.qty} × ${part.part_number} to ${where}.` })
  }

  const toggleTick = (id) => setTicked(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const attachTickedToSnag = async () => {
    const rows = buildSnagIpcPartLinks([...ticked], batchSnagId)
    if (!rows.length) {
      setAssignMessage({ type: 'error', text: 'Tick at least one part and choose a snag first.' })
      return
    }
    setBatchAttaching(true)
    setAssignMessage(null)
    const { error: attachError } = await supabase
      .from('snag_ipc_parts')
      .upsert(rows, { onConflict: 'snag_id,ipc_part_id', ignoreDuplicates: true })
    setBatchAttaching(false)
    if (attachError) {
      setAssignMessage({ type: 'error', text: attachError.message })
      return
    }
    const snag = snags.find(item => item.id === batchSnagId)
    setAssignMessage({ type: 'success', text: `Attached ${rows.length} part${rows.length === 1 ? '' : 's'}${snag ? ` to "${snag.title}"` : ''}.` })
    setTicked(new Set())
  }

  const assignPartToSnag = async (part) => {
    const snagId = assignSelections[part.id]
    const row = buildSnagIpcPartLink(part, snagId)
    if (!row) {
      setAssignMessage({ type: 'error', text: 'Choose a snag first.' })
      return
    }
    setAssigningPartId(part.id)
    setAssignMessage(null)
    const { error: assignError } = await supabase
      .from('snag_ipc_parts')
      .upsert([row], { onConflict: 'snag_id,ipc_part_id', ignoreDuplicates: true })
    setAssigningPartId('')
    if (assignError) {
      setAssignMessage({ type: 'error', text: assignError.message })
      return
    }
    const snag = snags.find(item => item.id === snagId)
    setAssignMessage({ type: 'success', text: `${part.part_number} assigned${snag ? ` to ${snag.title}` : ''}.` })
  }

  const createSnagFromPart = async (part) => {
    const snag = buildSnagFromIpcPart(part, activeVehicleId)
    if (!snag) {
      setAssignMessage({ type: 'error', text: 'Could not create a snag for this part.' })
      return
    }
    setCreatingPartId(part.id)
    setAssignMessage(null)
    const { data, error: snagError } = await supabase
      .from('snags')
      .insert([snag])
      .select('id, title, status, severity, reported_at')
      .single()
    if (snagError) {
      setCreatingPartId('')
      setAssignMessage({ type: 'error', text: snagError.message })
      return
    }
    const { error: linkError } = await supabase
      .from('snag_ipc_parts')
      .insert([buildSnagIpcPartLink(part, data.id)])
    setCreatingPartId('')
    if (linkError) {
      setAssignMessage({ type: 'error', text: linkError.message })
      return
    }
    setSnags(current => [data, ...current])
    setAssignSelections(current => ({ ...current, [part.id]: data.id }))
    setAssignMessage({ type: 'success', text: `Created snag "${data.title}" and linked ${part.part_number}.` })
  }

  const scoped = scopeVehicleLoad({
    activeVehicleId,
    loadedVehicleId,
    catalog,
    diagrams,
    parts,
    error,
    errorVehicleId,
  })
  const catalogForActiveVehicle = scoped.catalog
  const diagramsForActiveVehicle = scoped.diagrams
  const rawPartsForActiveVehicle = scoped.parts
  const activeOptionCodes = activeVehicle?.option_codes
  const activeAbsentCodes = activeVehicle?.option_codes_absent
  // Item numbers in number order, versions by part number; lines that don't fit
  // this car's option codes stay listed, greyed, at the bottom.
  const partsForActiveVehicle = useMemo(() =>
    sortByVehicleOptions(sortIpcParts(rawPartsForActiveVehicle), { option_codes: activeOptionCodes, option_codes_absent: activeAbsentCodes }),
    [rawPartsForActiveVehicle, activeOptionCodes, activeAbsentCodes])
  const misfitCount = useMemo(() => partsForActiveVehicle.filter(p => p.optionMisfit).length, [partsForActiveVehicle])
  const errorForActiveVehicle = scoped.error

  const linkReady = Boolean(linkD) && linkResult?.d === linkD

  const groups = useMemo(() => groupOptions(diagramsForActiveVehicle), [diagramsForActiveVehicle])
  const branches = useMemo(() => [...new Set(diagramsForActiveVehicle.map(d => d.branch).filter(Boolean))].sort(), [diagramsForActiveVehicle])
  const visibleDiagrams = useMemo(() => filterVisibleDiagrams(diagramsForActiveVehicle, {
    group, branch, hideEmptyDiagrams,
  }), [diagramsForActiveVehicle, group, branch, hideEmptyDiagrams])
  const diagramTree = useMemo(() => buildDiagramTree(visibleDiagrams), [visibleDiagrams])
  const selectedPath = useMemo(() => pathToDiagram(diagramTree, selectedDiagramId), [diagramTree, selectedDiagramId])
  const isOpen = (key, fallback) => (key in openNodes ? openNodes[key] : fallback)
  const toggleNode = (key, current) => setOpenNodes(prev => ({ ...prev, [key]: !current }))
  const pickDiagram = (id) => {
    setSelectedDiagramId(id)
    if (window.matchMedia?.('(max-width: 900px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
  }
  const selectedDiagram = visibleDiagrams.find(d => d.id === selectedDiagramId) || null
  const partFilterState = useMemo(() => buildPartFilterState({
    query, selectedDiagramId, group, branch,
  }), [query, selectedDiagramId, group, branch])
  const shownParts = useMemo(() => filterParts(partsForActiveVehicle, partFilterState), [partsForActiveVehicle, partFilterState])
  const isLinkedItem = part => linkReady && linkResult?.found && linkItems.size > 0 && linkItems.has(Number.parseInt(part.item_no, 10))

  // Bring the linked items (or the diagram on a phone) into view once they are on screen.
  const scrolledLink = useRef('')
  useEffect(() => {
    if (!linkReady || !linkResult?.found || scrolledLink.current === location.key) return
    scrolledLink.current = location.key
    requestAnimationFrame(() => {
      const row = document.querySelector('.ipc-parts-table tr.is-ref-focus')
      if (row) row.scrollIntoView({ block: 'center' })
      else if (window.matchMedia?.('(max-width: 900px)').matches) detailRef.current?.scrollIntoView({ block: 'start' })
    })
  }, [linkReady, linkResult?.found, location.key])

  useEffect(() => {
    if (!catalogForActiveVehicle || !visibleDiagrams.length) return
    if (visibleDiagrams.some(d => d.id === selectedDiagramId)) return
    // Start on a diagram that has parts, not an empty index page.
    setSelectedDiagramId((visibleDiagrams.find(d => Number(d.part_count || 0) > 0) || visibleDiagrams[0]).id)
  }, [catalogForActiveVehicle, selectedDiagramId, visibleDiagrams])

  if (!activeVehicle) return (
    <div className="page">
      <div className="page-header"><h2>IPC</h2></div>
      <div className="placeholder-card"><p>Select a vehicle to view its parts catalog</p></div>
    </div>
  )

  return (
    <div className="page">
      <div className="page-header">
        <h2>IPC</h2>
        <p className="page-sub">
          {activeVehicle.name}{activeVehicle.vin ? ` - VIN ${activeVehicle.vin}` : ''}
          {catalogForActiveVehicle ? ` - ${diagramsForActiveVehicle.length} diagrams - ${partsForActiveVehicle.length - misfitCount} applicable parts${misfitCount ? ` - ${misfitCount} not for this car (greyed)` : ''}` : ''}
        </p>
      </div>
      {errorForActiveVehicle && <div className="form-error">{errorForActiveVehicle}</div>}
      {linkReady && (
        <div className={linkResult?.found ? 'ref-banner' : 'proc-warning'} role="status">
          <span>
            {linkResult?.found
              ? <>Diagram {linkGroup}/{linkSub}{linkItems.size ? `, items ${[...linkItems].join(', ')} highlighted` : ''}</>
              : <>Diagram {linkGroup}/{linkSub} isn't in {activeVehicle.name}'s parts catalogue.</>}
            {refFrom ? <> · from <strong>{refFrom}</strong></> : null}
          </span>
          {refFrom && canGoBack() && <button className="row-btn" onClick={goBack}>← Back</button>}
        </div>
      )}
      {assignMessage && (
        <div className={assignMessage.type === 'error' ? 'form-error' : 'form-success'}>{assignMessage.text}</div>
      )}
      {loading ? (
        <div className="placeholder-card"><p>Loading IPC...</p></div>
      ) : !catalogForActiveVehicle ? (
        <div className="placeholder-card"><p>No IPC imported for this vehicle yet.</p></div>
      ) : (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="ipc-filter-grid">
            <div className="form-row-2">
              <div className="form-group">
                <label>Search parts</label>
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder="part number, replacement, name, usage, remarks" />
              </div>
              <div className="form-group">
                <label>Group</label>
                <select value={group} onChange={e => { setGroup(e.target.value); setSelectedDiagramId('') }}>
                  <option value="">All groups</option>
                  {groups.map(g => <option key={g.value} value={g.value}>{g.label} ({g.count})</option>)}
                </select>
              </div>
            </div>
            <div className="form-row-2">
              <div className="form-group">
                <label>Branch</label>
                <select value={branch} onChange={e => { setBranch(e.target.value); setSelectedDiagramId('') }}>
                  <option value="">All branches</option>
                  {branches.map(b => <option key={b} value={b}>{branchLabel(b)}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label>Catalog</label>
                <input value={`${catalogForActiveVehicle.source_name} - ${catalogForActiveVehicle.model_code || ''} ${catalogForActiveVehicle.engine_code || ''} ${catalogForActiveVehicle.gearbox_code || ''}`.trim()} readOnly />
              </div>
            </div>
            </div>
            <label className="ipc-checkbox">
              <input
                type="checkbox"
                checked={hideEmptyDiagrams}
                onChange={e => setHideEmptyDiagrams(e.target.checked)}
              />
              <span>Hide diagrams with 0 parts</span>
            </label>
          </div>

          <div className="ipc-layout">
            <nav className="ipc-tree" aria-label="Diagrams">
              {diagramTree.length === 0 && <div className="ipc-tree-empty">No diagrams match.</div>}
              {diagramTree.map(b => {
                const bOpen = isOpen(b.key, true)
                return (
                  <div key={b.key} className="ipc-tree-branch">
                    <button type="button" className="ipc-tree-row ipc-tree-branch-row" aria-expanded={bOpen} onClick={() => toggleNode(b.key, bOpen)}>
                      <span className="ipc-tree-caret" aria-hidden="true">{bOpen ? '▾' : '▸'}</span>
                      <span className="ipc-tree-name">{b.label}</span>
                      <span className="ipc-tree-meta" title={`${b.diagramCount} diagrams`}>{b.partCount.toLocaleString()} parts</span>
                    </button>
                    {bOpen && b.groups.map(g => {
                      const gOpen = isOpen(g.key, selectedPath?.groupKey === g.key)
                      return (
                        <div key={g.key} className="ipc-tree-group">
                          <button type="button" className={`ipc-tree-row ipc-tree-group-row${selectedPath?.groupKey === g.key ? ' has-selected' : ''}`} aria-expanded={gOpen} onClick={() => toggleNode(g.key, gOpen)}>
                            <span className="ipc-tree-caret" aria-hidden="true">{gOpen ? '▾' : '▸'}</span>
                            <span className="ipc-tree-code mono">{g.code}</span>
                            <span className="ipc-tree-name">{g.name || `Group ${g.code}`}</span>
                            <span className={`ipc-tree-count mono${g.partCount ? '' : ' is-empty'}`}>{g.partCount || 'no parts'}</span>
                          </button>
                          {gOpen && g.diagrams.map(d => {
                            const count = Number(d.part_count || 0)
                            return (
                              <button
                                type="button"
                                key={d.id}
                                className={`ipc-tree-row ipc-tree-diagram-row${selectedDiagramId === d.id ? ' is-selected' : ''}`}
                                aria-current={selectedDiagramId === d.id ? 'true' : undefined}
                                onClick={() => pickDiagram(d.id)}
                              >
                                <span className="ipc-tree-code mono">{d.subgroup}</span>
                                <span className="ipc-tree-name">{diagramTitle(d.diagram_title)}</span>
                                <span className={`ipc-tree-count mono${count ? '' : ' is-empty'}`}>{count || '–'}</span>
                              </button>
                            )
                          })}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </nav>

            <div className="ipc-detail-pane" ref={detailRef}>
              {selectedDiagram && (
                <div className="card ipc-diagram-card">
                  <div className="card-label">{selectedDiagram.catalog_group}/{selectedDiagram.subgroup}</div>
                  <h3 style={{ marginTop: 4 }}>{selectedDiagram.diagram_title}</h3>
                  {selectedDiagram.image_url && (
                    <div className="ipc-diagram-image">
                      <IpcDrawing src={selectedDiagram.image_url} alt={selectedDiagram.diagram_title} />
                    </div>
                  )}
                  {selectedDiagram.source_url && (
                    <button className="row-btn" style={{ marginTop: 10 }} onClick={() => window.open(selectedDiagram.source_url, '_blank', 'noopener')}>Open source</button>
                  )}
                </div>
              )}
              <div className="ipc-parts-panel">
                <div className="ipc-parts-panel-header">
                  <span>Parts</span>
                  <strong>{shownParts.length}</strong>
                </div>
                {ticked.size > 0 && (
                  <div className="ipc-batch-bar" role="region" aria-label="Ticked parts">
                    <span className="ipc-batch-count"><strong>{ticked.size}</strong> ticked</span>
                    <select
                      value={batchSnagId}
                      onChange={e => setBatchSnagId(e.target.value)}
                      disabled={snagsLoading || snags.length === 0}
                      aria-label="Snag to attach the ticked parts to"
                    >
                      <option value="">{snagsLoading ? 'Loading snags...' : snags.length ? 'Choose a snag...' : 'No snags yet'}</option>
                      {snags.map(snag => (
                        <option key={snag.id} value={snag.id}>{snag.title} ({snag.status})</option>
                      ))}
                    </select>
                    <button
                      className="row-btn vehicle-tab-active"
                      onClick={attachTickedToSnag}
                      disabled={!batchSnagId || batchAttaching}
                    >
                      {batchAttaching ? 'Attaching...' : 'Attach to snag'}
                    </button>
                    <button className="row-btn" onClick={() => setTicked(new Set())} disabled={batchAttaching}>Clear</button>
                  </div>
                )}
                <div className="table-wrapper ipc-parts-table">
                  <table className="data-table">
                    <thead><tr>
                      <th className="ipc-tick-cell">
                        <input
                          type="checkbox"
                          aria-label="Tick all parts shown"
                          checked={shownParts.length > 0 && shownParts.every(p => ticked.has(p.id))}
                          onChange={e => setTicked(current => {
                            const next = new Set(current)
                            shownParts.forEach(p => (e.target.checked ? next.add(p.id) : next.delete(p.id)))
                            return next
                          })}
                        />
                      </th>
                      <th>Item</th><th>Part Number</th><th>Name</th><th>Qty</th><th>Replacement</th><th>Notes</th><th></th></tr></thead>
                    <tbody>{shownParts.map(part => (
                      <tr key={part.id} className={[part.optionMisfit && 'ipc-part-misfit', ticked.has(part.id) && 'is-ticked', isLinkedItem(part) && 'is-ref-focus'].filter(Boolean).join(' ') || undefined}>
                        <td className="ipc-tick-cell">
                          <label className="ipc-tick">
                            <input
                              type="checkbox"
                              checked={ticked.has(part.id)}
                              onChange={() => toggleTick(part.id)}
                              aria-label={`Tick item ${part.item_no || ''} ${part.part_number}`}
                            />
                          </label>
                        </td>
                        <td className="mono">{part.item_no || '-'}</td>
                        <td className="mono primary">{part.part_number}</td>
                        <td>
                          {part.name}
                          {part.optionMisfit && <div className="ipc-misfit-tag">Not for this car: {part.optionMisfit}</div>}
                        </td>
                        <td className="mono">{part.quantity || '-'}</td>
                        <td className="mono">{part.replacement_numbers || '-'}</td>
                        <td style={{ fontSize: 12, color: 'var(--text-faint)' }}>{[part.usage, part.remarks].filter(Boolean).join(' - ') || '-'}</td>
                        <td>
                          <div className="ipc-part-actions">
                            <div className="row-actions">
                              <button className="row-btn" onClick={() => copyText(part.part_number)}>Copy</button>
                              {part.price_url && <button className="row-btn" onClick={() => window.open(part.price_url, '_blank', 'noopener')}>Price</button>}
                            </div>
                            <div className="ipc-assign-row">
                              <select
                                value={assignSelections[part.id] || ''}
                                onChange={e => setAssignSelections(current => ({ ...current, [part.id]: e.target.value }))}
                                disabled={snagsLoading || snags.length === 0}
                                title="Assign this IPC part to an existing snag"
                              >
                                <option value="">{snagsLoading ? 'Loading snags...' : snags.length ? 'Assign to snag...' : 'No snags'}</option>
                                {snags.map(snag => (
                                  <option key={snag.id} value={snag.id}>
                                    {snag.title} ({snag.status})
                                  </option>
                                ))}
                              </select>
                              <button
                                className="row-btn vehicle-tab-active"
                                onClick={() => assignPartToSnag(part)}
                                disabled={!assignSelections[part.id] || assigningPartId === part.id}
                              >
                                {assigningPartId === part.id ? 'Assigning...' : 'Assign'}
                              </button>
                              <button
                                className="row-btn"
                                onClick={() => createSnagFromPart(part)}
                                disabled={creatingPartId === part.id}
                              >
                                {creatingPartId === part.id ? 'Creating...' : 'Create snag'}
                              </button>
                            </div>
                            <div className="ipc-assign-row">
                              <select
                                value={buyTargets[part.id] || 'wanted'}
                                onChange={e => setBuyTargets(current => ({ ...current, [part.id]: e.target.value }))}
                                title="Add this part to an open job or the wish list"
                              >
                                <option value="wanted">Wish list</option>
                                {openJobs.map(job => <option key={job.id} value={job.id}>Job: {job.title}</option>)}
                              </select>
                              <button className="row-btn" onClick={() => addPartToBuy(part)} disabled={addingPartId === part.id}>
                                {addingPartId === part.id ? 'Adding...' : 'Add to buy'}
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
