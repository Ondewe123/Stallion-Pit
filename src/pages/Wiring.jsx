import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useVehicle } from '../contexts/VehicleContext'
import { useSubView } from '../lib/useSubView'
import {
  centreOn, clampView, decodeColour, decodeSize, fitHeight, hitTest, legendFor, linkedNets, locationsFor,
  componentNets, partBox, placeLabel, netForToken, netInfo, netsBox, WIRE_COLOURS, searchOtherDiagrams, searchTokens, splitPin, toDiagram, zoomAt,
} from '../lib/wiring/model'
import { getBlob, getJson, isMissing, isSaved, saveAllOffline, wiringPath } from '../lib/wiring/store'

const FINGER = 14 // px: how close a tap must be to a wire or label

// The diagram drawing itself: set once per diagram, never re-rendered while panning.
const Markup = memo(function Markup({ html }) {
  return <g dangerouslySetInnerHTML={{ __html: html }} />
})

// Size of an element that may mount later (callback ref), kept current with ResizeObserver.
function useSize() {
  const [el, setEl] = useState(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [setEl, size]
}

function Viewer({ d, view, setView, size, overlay, onTap }) {
  const ref = useRef(null)
  const pointers = useRef(new Map())
  const gesture = useRef(null)
  const viewRef = useRef(view)
  useEffect(() => { viewRef.current = view }, [view])

  const local = e => {
    const r = ref.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = e => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0018))
      setView(v => clampView(zoomAt(v, f, e.clientX - r.left, e.clientY - r.top), d, r.width, r.height))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [d, setView])

  const down = e => {
    ref.current.setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, local(e))
    const pts = [...pointers.current.values()]
    if (pts.length === 1) gesture.current = { kind: 'pan', start: pts[0], last: pts[0], moved: 0, t: Date.now() }
    else if (pts.length === 2) {
      gesture.current = { kind: 'pinch', dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }, moved: 99 }
    }
  }
  const move = e => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, local(e))
    const g = gesture.current
    if (!g) return
    const pts = [...pointers.current.values()]
    if (g.kind === 'pan' && pts.length === 1) {
      const p = pts[0]
      const dx = p.x - g.last.x, dy = p.y - g.last.y
      g.moved += Math.abs(dx) + Math.abs(dy); g.last = p
      if (g.moved > 5) setView(v => clampView({ ...v, tx: v.tx + dx, ty: v.ty + dy }, d, size.w, size.h))
    } else if (g.kind === 'pinch' && pts.length >= 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }
      const f = dist / (g.dist || dist)
      setView(v => {
        const z = zoomAt(v, f, mid.x, mid.y)
        return clampView({ ...z, tx: z.tx + mid.x - g.mid.x, ty: z.ty + mid.y - g.mid.y }, d, size.w, size.h)
      })
      g.dist = dist; g.mid = mid
    }
  }
  const up = e => {
    const g = gesture.current
    const p = pointers.current.get(e.pointerId)
    pointers.current.delete(e.pointerId)
    if (g?.kind === 'pan' && g.moved <= 5 && Date.now() - g.t < 600 && p) {
      const pt = toDiagram(viewRef.current, p.x, p.y)
      onTap(pt.x, pt.y, FINGER / viewRef.current.s)
    }
    if (pointers.current.size === 0) gesture.current = null
    else if (pointers.current.size === 1) {
      const only = [...pointers.current.values()][0]
      gesture.current = { kind: 'pan', start: only, last: only, moved: 99, t: 0 }
    }
  }

  return (
    <svg ref={ref} className="wr-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      role="img" aria-label="Wiring diagram. Drag to move, pinch or scroll to zoom, tap a wire or code.">
      <style>{'.wr-canvas text{font-family:Arial,Helvetica,sans-serif;font-size:6px;fill:#000;stroke:#000;stroke-width:.1}'}</style>
      <g transform={`translate(${view.tx} ${view.ty}) scale(${view.s})`}>
        <rect x="0" y="0" width={d.w} height={d.h} fill="#fff" />
        <Markup html={d.markup} />
        {overlay}
      </g>
    </svg>
  )
}

function Colour({ code }) {
  const name = decodeColour(code)
  return <span className="wr-colour"><b>{code}</b>{name && <> = {name}</>}</span>
}

function WireDetails({ d, nets, onPin, onJump, onShow }) {
  const infos = nets.map(n => netInfo(d, n)).filter(Boolean)
  if (!infos.length) return null
  const all = k => [...new Set(infos.flatMap(i => i[k]))]
  const colours = all('colours'), sizes = all('sizes'), pins = all('pins'), ends = all('ends'), splices = all('splices')
  const jumps = infos.flatMap(i => i.jumps)
  const tracks = infos.flatMap(i => i.tracks).filter(Boolean)
  return (
    <div className="wr-detail">
      <div className="wr-detail-head">Wire{nets.length > 1 ? ` (${nets.length} parts joined by track links)` : ''}</div>
      {colours.length > 0 && <div className="wr-row"><span className="wr-k">Colour</span><span>{colours.map((c, i) => <span key={c}>{i > 0 && ', '}<Colour code={c} /></span>)}</span></div>}
      {sizes.length > 0 && <div className="wr-row"><span className="wr-k">Size</span><span>{sizes.map(decodeSize).join(', ')}</span></div>}
      {pins.length > 0 && <div className="wr-row"><span className="wr-k">Through</span><span className="wr-chips">{pins.map(p => <button key={p} type="button" className="wr-chip" onClick={() => onPin(p)}>{p}</button>)}</span></div>}
      {ends.length > 0 && <div className="wr-row"><span className="wr-k">Ends at</span><span>{ends.join(' · ')}</span></div>}
      {splices.length > 0 && <div className="wr-row"><span className="wr-k">Joins</span><span className="wr-chips">{splices.map(s => <button key={s} type="button" className="wr-chip" onClick={() => onPin(s)}>{s}</button>)}</span></div>}
      {jumps.length > 0 && <div className="wr-row"><span className="wr-k">Continues</span><span className="wr-chips">{jumps.map((j, i) => <button key={i} type="button" className="wr-chip" onClick={() => onJump(j)}>track {j.from} → {j.to}</button>)}</span></div>}
      {tracks.length > 0 && <div className="wr-row"><span className="wr-k">{d.rows ? 'Columns' : 'Tracks'}</span><span>{Math.min(...tracks)}{Math.max(...tracks) !== Math.min(...tracks) ? `–${Math.max(...tracks)}` : ''}</span></div>}
      <div className="wr-actions"><button type="button" className="btn-secondary" onClick={onShow}>Show whole wire</button></div>
      <p className="wr-note">Lit up from the drawing’s own lines and junction dots. Splices and earths named under “Joins” connect to other wires too: tap one to find them.</p>
    </div>
  )
}

function PartWires({ d, code, groups, onPick, onShow }) {
  return (
    <div className="wr-detail">
      <div className="wr-detail-head">Wires at {code} <span className="wr-muted">{groups.length}</span></div>
      <ol className="wr-wires">
        {groups.map((g, gi) => {
          const infos = g.map(n => netInfo(d, n)).filter(Boolean)
          const colours = [...new Set(infos.flatMap(i => i.colours))]
          const ends = [...new Set(infos.flatMap(i => i.ends))]
          const pins = [...new Set(infos.flatMap(i => i.pins))]
          return (
            <li key={gi}><button type="button" className="wr-wire" onClick={() => onPick(g)}>
              <span className="wr-swatch" style={{ background: WIRE_COLOURS[gi % WIRE_COLOURS.length] }} />
              <span>
                <b>{colours.length ? colours.map(c => decodeColour(c) || c).join(' → ') : 'wire'}</b>
                <span className="wr-muted"> {[...ends, ...pins.filter(p => !ends.includes(p))].join(' · ')}</span>
              </span>
            </button></li>
          )
        })}
      </ol>
      <div className="wr-actions"><button type="button" className="btn-secondary" onClick={onShow}>Show all these wires</button></div>
      <p className="wr-note">Each wire that ends at this part has its own colour. Tap one for its full details.</p>
    </div>
  )
}

function LocationImage({ uid, vehicleId, name, alt }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true, made = null
    getBlob(wiringPath(uid, vehicleId, `img/${name}`))
      .then(({ blob }) => { if (alive) { made = URL.createObjectURL(blob); setUrl(made) } })
      .catch(() => alive && setFailed(true))
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
  }, [uid, vehicleId, name])
  if (failed) return <div className="wr-note">Picture {name} not available offline.</div>
  return url ? <img className="wr-loc-img" src={url} alt={alt} /> : <div className="wr-note">Loading picture…</div>
}

function WhereItIs({ code, entries, uid, vehicleId, onClose }) {
  return (
    <div className="wr-detail">
      <div className="wr-detail-head">
        <button type="button" className="btn-back" onClick={onClose}>← Back</button>
        <span>Where {code} is</span>
      </div>
      {entries.map((e, i) => (
        <div key={i} className="wr-loc">
          <div className="wr-loc-title">{e.pageTitle} · No. {e.page}/{e.sub}</div>
          <p className="wr-loc-item"><b>{e.item.n}</b> – {e.item.title}</p>
          {e.item.notes.map((n, k) => <p key={k} className="wr-note">{n}</p>)}
          {e.overview.map(img => (
            <figure key={img}>
              <LocationImage uid={uid} vehicleId={vehicleId} name={img} alt={`${e.pageTitle}, item ${e.item.n}`} />
              <figcaption>Look for <b>{e.item.n}</b> on this picture</figcaption>
            </figure>
          ))}
          {e.details.map(sub => (
            <div key={sub.sub}>
              <div className="wr-loc-title">Fitting location · No. {e.page}/{sub.sub}</div>
              {sub.imgs.map(img => <LocationImage key={img} uid={uid} vehicleId={vehicleId} name={img} alt={`Fitting location ${e.page}/${sub.sub}`} />)}
              {sub.items.length > 0 && (
                <ul className="wr-loc-list">{sub.items.map((it, k) => <li key={k}><b>{it.n}</b> – {it.title}{it.codes.length ? ` (${it.codes.join(', ')})` : ''}</li>)}</ul>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export default function Wiring() {
  const { user } = useAuth()
  const { activeVehicle } = useVehicle()
  const uid = user?.id, vid = activeVehicle?.id
  // Loaded results carry the key they were loaded for, so a change of car or diagram shows
  // "loading" straight away without resetting state inside an effect.
  const idxKey = `${uid}:${vid}`
  const [idxRes, setIdxRes] = useState({ key: null })
  const indexState = idxRes.key === idxKey ? idxRes.state : 'loading'   // loading | ready | none | error
  const index = indexState === 'ready' ? idxRes.data : null
  const [no, setNo] = useState(() => localStorage.getItem('sp-wiring-diagram') || '')
  const [dRes, setDRes] = useState({ key: null })
  const [locs, setLocs] = useState(null)
  const [query, setQueryRaw] = useState('')
  const [hitIdx, setHitIdx] = useState(0)
  const [pick, setPick] = useState({ key: null, sel: null, nets: [] })   // selection, valid for one diagram
  const [view, setView] = useState({ s: 1, tx: 0, ty: 0 })
  const [saveState, setSaveState] = useState(null)
  const [savedHere, setSavedHere] = useState(false)
  const [sub, setSub] = useSubView('map')
  const [wrapRef, size] = useSize()

  // index of the car's wiring set
  useEffect(() => {
    if (!uid || !vid) return
    let alive = true
    const key = `${uid}:${vid}`
    getJson(wiringPath(uid, vid, 'index.json'))
      .then(({ data, offline: off }) => {
        if (!alive) return
        setIdxRes({ key, state: 'ready', data, offline: off })
        if (data.locations) getJson(wiringPath(uid, vid, data.locations)).then(r => alive && setLocs(r.data)).catch(() => {})
        isSaved(wiringPath(uid, vid, data.diagrams[data.diagrams.length - 1]?.file || '')).then(v => alive && setSavedHere(v))
      })
      .catch(err => { if (alive) setIdxRes({ key, state: isMissing(err) ? 'none' : 'error' }) })
    return () => { alive = false }
  }, [uid, vid])

  const meta = index?.diagrams.find(x => x.no === no) || index?.diagrams[0]
  const dKey = meta ? `${idxKey}:${meta.file}` : null
  const d = dRes.key === dKey ? dRes.data || null : null
  const dError = dRes.key === dKey ? dRes.error || null : null
  const offline = (dRes.key === dKey && dRes.offline) || (idxRes.key === idxKey && idxRes.offline) || false
  const sel = pick.key === dKey ? pick.sel : null
  const nets = useMemo(() => (pick.key === dKey ? pick.nets : []), [pick, dKey])
  const groups = useMemo(() => (pick.key === dKey ? pick.groups || [] : []), [pick, dKey])
  const select = useCallback((s, n = [], g = null) => setPick({ key: dKey, sel: s, nets: n, groups: g }), [dKey])
  // A part lights every wire that ends at it, each in its own colour; a pin or label lights its one wire.
  const selectToken = useCallback(ti => {
    const t = d.tokens[ti]
    const comp = t.k === 'part' ? componentNets(d, ti) : []
    if (comp.length) {
      const g = comp.map(n => linkedNets(d, n))
      select({ kind: 'token', i: ti }, [...new Set(g.flat())], g)
      return
    }
    const n = netForToken(d, t)
    select({ kind: 'token', i: ti }, n >= 0 ? linkedNets(d, n) : [])
  }, [d, select])
  const setQuery = q => { setQueryRaw(q); setHitIdx(0) }
  const chooseDiagram = n => { setNo(n); setHitIdx(0); localStorage.setItem('sp-wiring-diagram', n) }

  // the chosen diagram
  useEffect(() => {
    if (!meta || !uid || !vid) return
    let alive = true
    const key = `${uid}:${vid}:${meta.file}`
    getJson(wiringPath(uid, vid, meta.file))
      .then(({ data, offline: off }) => { if (alive) setDRes({ key, data, offline: off }) })
      .catch(err => alive && setDRes({ key, error: err.message || String(err) }))
    return () => { alive = false }
  }, [meta, uid, vid])

  // fit the strip's height when a diagram arrives or the window changes size a lot
  const fitted = useRef(null)
  const lastSize = useRef(null)
  useEffect(() => {
    if (!d || !size.w || !size.h) return
    const prev = lastSize.current
    lastSize.current = { w: size.w, h: size.h }
    const fresh = () => clampView(fitHeight(d, size.w, size.h), d, size.w, size.h)
    // Fit the strip for a new diagram. After a resize (a keyboard opening, a tablet turning,
    // the toolbar reflowing) keep the same spot in the middle of the view, unless the strip
    // was still at its fitted size, in which case fit it to the new size.
    if (fitted.current !== d.no || !prev) { fitted.current = d.no; setView(fresh()); return }
    setView(v => {
      const wasFit = Math.abs(v.s - fitHeight(d, prev.w, prev.h).s) < 1e-6
      if (wasFit) return fresh()
      const cx = (prev.w / 2 - v.tx) / v.s, cy = (prev.h / 2 - v.ty) / v.s
      return clampView(centreOn(cx, cy, size.w, size.h, v.s), d, size.w, size.h)
    })
  }, [d, size.w, size.h])

  const hits = useMemo(() => (d ? searchTokens(d, query) : []), [d, query])
  const elsewhere = useMemo(() => (query.trim().length >= 2 ? searchOtherDiagrams(index, query, meta?.no) : []), [index, query, meta?.no])

  const focus = useCallback((x, y, minScale = 2.2) => {
    if (!d || !size.w) return
    setView(v => clampView(centreOn(x, y, size.w, size.h, Math.max(v.s, minScale * Math.max(size.h / d.h, 0.5))), d, size.w, size.h))
  }, [d, size.w, size.h])

  const focusNets = useCallback(list => {
    const b = d && netsBox(d, list)
    if (!b || !size.w) return
    const s = Math.min(size.w / (b.x1 - b.x0 + 60), size.h / (b.y1 - b.y0 + 60), 6)
    setView(clampView(centreOn((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, size.w, size.h, s), d, size.w, size.h))
  }, [d, size.w, size.h])

  const goToHit = useCallback(i => {
    const h = hits[i]
    if (!h) return
    setHitIdx(i)
    selectToken(h.i)
    const own = h.k === 'part' ? componentNets(d, h.i) : []
    const b = own.length ? partBox(d, h.i, own) : null
    if (b && size.w) {
      // Fit the part and the first stretch of each of its wires, with room around them.
      // Capped so a tall portrait screen (already drawn large at fit) isn't filled by one label.
      const fit = size.h / d.h
      const s = Math.min(size.w / (b.x1 - b.x0 + 90), size.h / (b.y1 - b.y0 + 110), 2.6)
      setView(clampView(centreOn((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, size.w, size.h, Math.max(s, fit * 1.15)), d, size.w, size.h))
    } else focus(h.x + 6, h.y - 2, 2.6)
  }, [hits, d, size.w, size.h, focus, selectToken])

  // Typing a search goes to the first match after a short pause.
  const autoKey = useRef('')
  useEffect(() => {
    if (!d || !hits.length || query.trim().length < 2) return
    const key = `${d.no}:${query}`
    if (autoKey.current === key) return
    const id = setTimeout(() => { autoKey.current = key; goToHit(0) }, 650)
    return () => clearTimeout(id)
  }, [d, hits, query, goToHit])

  const onTap = useCallback((x, y, tol) => {
    const hit = hitTest(d, x, y, tol)
    if (!hit) { select(null); return }
    if (hit.type === 'ref') {
      const r = d.refs[hit.ref]
      const mate = r.mate != null ? d.refs[r.mate] : null
      const start = r.net ?? (mate ? mate.net : -1)
      select({ kind: 'jump', from: r.from, to: r.to }, start >= 0 ? linkedNets(d, start) : [])
      if (mate) focus(mate.x, mate.y - 30)
      else if (d.tracks[r.to] != null) focus(d.tracks[r.to], d.h * 0.6)
      return
    }
    if (hit.type === 'token') { selectToken(hit.token); return }
    select({ kind: 'net' }, linkedNets(d, hit.net))
  }, [d, focus, select, selectToken])

  const searchFor = useCallback(code => { setQuery(code); setSub('map') }, [setSub])

  const zoomBy = f => setView(v => clampView(zoomAt(v, f, size.w / 2, size.h / 2), d, size.w, size.h))
  const fit = () => d && setView(clampView(fitHeight(d, size.w, size.h), d, size.w, size.h))

  const saveAll = async () => {
    setSaveState({ done: 0, total: 1 })
    const res = await saveAllOffline(uid, vid, index, (done, total) => setSaveState({ done, total }))
    setSaveState({ ...res, finished: true })
    setSavedHere(res.failed === 0)
  }

  // ------------------------------------------------------------ overlay
  const overlay = useMemo(() => {
    if (!d) return null
    const parts = []
    const sw = Math.max(0.6, 1.4 / view.s)
    const colourOf = new Map()
    groups.forEach((g, gi) => g.forEach(ni => { if (!colourOf.has(ni)) colourOf.set(ni, WIRE_COLOURS[gi % WIRE_COLOURS.length]) }))
    if (groups.length) parts.push(<rect key="dim" className="wr-dim" x={0} y={0} width={d.w} height={d.h} />)
    nets.forEach(ni => d.nets[ni]?.r.forEach((r, k) => {
      const thin = !r[4]
      const c = colourOf.get(ni)
      parts.push(<rect key={`n${ni}-${k}`} className={c ? 'wr-lit wr-lit-c' : 'wr-lit'} style={c ? { fill: c } : undefined} x={r[0] - (thin ? 0.9 : 0.6)} y={r[1] - (thin ? 0.9 : 0.6)}
        width={Math.max(r[2], 0) + (thin ? 1.8 : 1.2)} height={Math.max(r[3], 0) + (thin ? 1.8 : 1.2)} />)
    }))
    if (query) hits.slice(0, 120).forEach((h, k) => parts.push(
      <circle key={`h${k}`} className={k === hitIdx ? 'wr-hit wr-hit-on' : 'wr-hit'} cx={h.x + Math.min(h.t.length, 6) * 1.6} cy={h.y - 2} r={k === hitIdx ? 9 : 6} strokeWidth={sw} />))
    if (sel?.kind === 'token') {
      const t = d.tokens[sel.i]
      if (t?.k === 'part') parts.push(<circle key="ring" className="wr-ring" cx={t.x + Math.min(t.t.length, 6) * 3} cy={t.y - 3} r={30} strokeWidth={Math.max(1.6, 3 / view.s)} />)
      if (t && t.r) {
        // sideways label (Mercedes WIS): same box, turned about the label's centre
        const w = Math.max(t.t.length, 2) * (t.big ? 6 : 3.6) + 3, h = t.big ? 11 : 8.5
        const cx = t.x + 1.5 * Math.min(t.t.length, 6), cy = t.y - 2
        parts.push(<rect key="sel" className="wr-sel" x={cx - w / 2} y={cy - h / 2} width={w} height={h} transform={`rotate(${-t.r} ${cx} ${cy})`} strokeWidth={sw} />)
      } else if (t) parts.push(<rect key="sel" className="wr-sel" x={t.x - 1.5} y={t.y - (t.big ? 9 : 6.5)} width={Math.max(t.t.length, 2) * (t.big ? 6 : 3.6) + 3} height={t.big ? 11 : 8.5} strokeWidth={sw} />)
    }
    return parts
  }, [d, nets, groups, hits, hitIdx, sel, query, view.s])

  // ------------------------------------------------------------ panel content
  const selTok = sel?.kind === 'token' && d ? d.tokens[sel.i] : null
  const tokenPanel = selTok && (() => {
    const pin = splitPin(selTok.t)
    const code = pin ? pin.connector : selTok.t
    const leg = legendFor(d, code, selTok.p)
    const where = locationsFor(code, locs)
    return (
      <div className="wr-detail">
        <div className="wr-detail-head"><span className="wr-code">{selTok.t}</span><span className="wr-muted">{placeLabel(d, selTok.x + 1.5 * Math.min(selTok.t.length, 6), selTok.y - 2, selTok.p)}</span></div>
        {pin && <p>Pin <b>{pin.pin}</b> of connector <b>{pin.connector}</b>{leg ? `: ${leg.desc}` : ''}</p>}
        {!pin && leg && <p>{leg.desc}</p>}
        {leg?.loc && d.rows && <p className="wr-muted">On this sheet at grid {leg.loc}</p>}
        {selTok.k === 'colour' && <p>Wire colour: <Colour code={selTok.t} /></p>}
        {selTok.k === 'size' && <p>Wire size {decodeSize(selTok.t)}</p>}
        {!leg && !pin && selTok.k !== 'colour' && selTok.k !== 'size' && <p className="wr-muted">Not in this sheet’s legend.</p>}
        <div className="wr-actions">
          <button type="button" className="btn-secondary" onClick={() => searchFor(code)}>Find every {code}</button>
          {where.length > 0 && <button type="button" className="btn-secondary" onClick={() => setSub('where')}>Where it is in the car</button>}
        </div>
      </div>
    )
  })()

  const diffs = d?.diffs || []

  // ------------------------------------------------------------ render
  if (!activeVehicle) return (
    <div className="page"><div className="page-header"><h2>Wiring</h2></div>
      <div className="placeholder-card"><p>Select a vehicle to see its wiring diagrams</p></div></div>
  )

  const header = (
    <div className="page-header wr-header">
      <div><h2>Wiring</h2><p className="page-sub">{activeVehicle.name} · VW current flow diagrams, joined sheet to sheet</p></div>
      {index && (
        <button type="button" className="btn-secondary wr-save" onClick={saveAll} disabled={saveState && !saveState.finished}>
          {saveState && !saveState.finished ? `${saveState.done}/${saveState.total}…`
            : savedHere ? 'Saved on this device ✓' : 'Save all for offline'}
        </button>
      )}
    </div>
  )

  if (indexState === 'loading') return <div className="page">{header}<div className="placeholder-card"><p>Loading wiring diagrams…</p></div></div>
  if (indexState === 'none') return <div className="page">{header}<div className="placeholder-card"><p>No wiring diagrams are loaded for this car yet.</p></div></div>
  if (indexState === 'error') return <div className="page">{header}<div className="form-error">Couldn’t load the wiring diagrams. Check your signal and try again.</div></div>

  const whereEntries = selTok ? locationsFor(splitPin(selTok.t)?.connector || selTok.t, locs) : []
  const panel = sub === 'where' && selTok && whereEntries.length
    ? <WhereItIs code={splitPin(selTok.t)?.connector || selTok.t} entries={whereEntries} uid={uid} vehicleId={vid} onClose={() => setSub('map')} />
    : (
      <>
        {tokenPanel}
        {groups.length > 0 && selTok && <PartWires d={d} code={selTok.t} groups={groups} onShow={() => focusNets(nets)} onPick={g => { select({ kind: 'net' }, g); focusNets(g) }} />}
        {nets.length > 0 && !groups.length && <WireDetails d={d} nets={nets} onPin={searchFor} onShow={() => focusNets(nets)} onJump={j => {
          const m = j.mate != null ? d.refs[j.mate] : null
          if (m) focus(m.x, m.y - 30)
          else if (d.tracks[j.to] != null) focus(d.tracks[j.to], d.h * 0.6)
        }} />}
        {sel?.kind === 'jump' && nets.length === 0 && <div className="wr-detail"><p>Continues at track {sel.to}.</p></div>}
        {query && (
          <div className="wr-results">
            <div className="wr-detail-head">{hits.length ? `${hits.length}${hits.length === 200 ? '+' : ''} matches for “${query}”` : `No “${query}” on this diagram`}</div>
            <ol>
              {hits.slice(0, 60).map((h, i) => (
                <li key={h.i}><button type="button" className={i === hitIdx ? 'wr-result on' : 'wr-result'} onClick={() => goToHit(i)}>
                  <b>{h.t}{h.name && <span className="wr-name"> {h.name}</span>}</b><span className="wr-muted">{placeLabel(d, h.x + 1.5 * Math.min(h.t.length, 6), h.y - 2, h.page)}</span>
                </button></li>
              ))}
            </ol>
            {elsewhere.length > 0 && (
              <div className="wr-elsewhere">
                <div className="wr-k">Also on</div>
                {elsewhere.map(g => (
                  <div key={g.no}>
                    <button type="button" className="wr-chip" onClick={() => chooseDiagram(g.no)}>No. {g.no} · {g.label}</button>
                    <p className="wr-note">{g.found.map(([c, desc]) => `${c} ${desc}`).join(' · ')}{g.more ? ` · +${g.more} more` : ''}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {!sel && nets.length === 0 && !query && (
          <div className="wr-detail wr-help">
            <p><b>Search</b> a part by name or code (throttle, ignition coil, J687) or a pin (T11c, T121/34). <b>Tap a wire</b> to light it up end to end, across sheets. <b>Tap a code</b> for its name and where it is. Boxed numbers jump to the track they name.</p>
          </div>
        )}
      </>
    )

  const showPanel = !!d && (!!sel || nets.length > 0 || !!query.trim())
  const diagramGroups = [...new Set(index.diagrams.map(x => x.group))]

  return (
    <div className="page wr-page">
      <h2 className="sr-only">Wiring</h2>
      <div className="wr-toolbar">
        <select value={meta?.no || ''} onChange={e => chooseDiagram(e.target.value)} aria-label="Diagram">
          {diagramGroups.map(g => (
            <optgroup key={g} label={g}>
              {index.diagrams.filter(x => x.group === g).map(x => <option key={x.no} value={x.no}>No. {x.no} · {x.label}</option>)}
            </optgroup>
          ))}
        </select>
        <form className="wr-search" onSubmit={e => { e.preventDefault(); goToHit(hits.length ? (hitIdx + (sel ? 1 : 0)) % hits.length : 0) }}>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search part, pin or name" aria-label="Search the diagram" />
          {query && hits.length > 0 && <span className="wr-count">{hitIdx + 1}/{hits.length}</span>}
          <button type="submit" className="btn-secondary" disabled={!hits.length}>Next</button>
        </form>
        <div className="wr-zoom">
          <button type="button" className="btn-secondary" onClick={() => zoomBy(1 / 1.5)} aria-label="Zoom out">−</button>
          <button type="button" className="btn-secondary" onClick={() => zoomBy(1.5)} aria-label="Zoom in">+</button>
          <button type="button" className="btn-secondary" onClick={fit}>Fit</button>
        </div>
        {meta?.pair && diffs.length > 0 && (
          <details className="wr-diff">
            <summary title={`Pins whose wire colours differ from No. ${meta.pair}`}>≠ No. {meta.pair}<span className="wr-wide">: {diffs.length} pin{diffs.length === 1 ? '' : 's'}</span></summary>
            {diffs.slice(0, 8).map(x => <button key={x.pin} type="button" className="wr-chip" title={`here ${x.here.join(', ')} · No. ${meta.pair}: ${x.other.join(', ')}`} onClick={() => searchFor(x.pin)}>{x.pin}</button>)}
            {' '}Check your car’s build date, or go by wire colour.
          </details>
        )}
        {(index.note || meta?.why) && (
          <details className="wr-diff wr-note-pill">
            <summary title={index.note?.long || meta?.why}>⚠<span className="wr-wide"> {index.note?.short || 'May not fit'}</span></summary>
            {index.note?.long && <p>{index.note.long}</p>}
            {meta?.why && <p>This diagram is probably not on your car ({meta.why}).</p>}
          </details>
        )}
        {offline && <span className="stamp">Offline copy</span>}
        <button type="button" className="btn-secondary wr-save" onClick={saveAll} disabled={saveState && !saveState.finished} title="Keep every diagram and location picture on this device">
          {saveState && !saveState.finished ? `${saveState.done}/${saveState.total}…` : savedHere ? 'Offline ✓' : '⤓ Offline'}
        </button>
      </div>
      <div className={showPanel ? 'wr-body' : 'wr-body wr-body-full'}>
        <div className="wr-stage" ref={wrapRef}>
          {dError && <div className="form-error">Couldn’t open this diagram: {dError}</div>}
          {!d && !dError && <div className="wr-loading">Loading No. {meta?.no}…</div>}
          {d && size.w > 0 && <Viewer d={d} view={view} setView={setView} size={size} overlay={overlay} onTap={onTap} />}
        </div>
        {showPanel && <aside className="wr-panel">{panel}</aside>}
      </div>
    </div>
  )
}
