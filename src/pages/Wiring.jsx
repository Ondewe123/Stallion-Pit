import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useVehicle } from '../contexts/VehicleContext'
import { useSubView } from '../lib/useSubView'
import {
  centreOn, clampView, decodeColour, decodeSize, fitHeight, hitTest, legendFor, linkedNets, locationsFor,
  componentNets, hasRealColours, insulation, partBox, placeLabel, netForToken, netInfo, netsBox, textOnlyMarkup, WIRE_COLOURS, wirePieces,
  searchOtherDiagrams, searchTokens, splitPin, zoomAt,
} from '../lib/wiring/model'
import { getBlob, getJson, isMissing, isSaved, saveAllOffline, wiringPath } from '../lib/wiring/store'
import { Viewer, WirePaint } from '../components/WiringViewer'
import { useSize } from '../lib/wiring/useSize'
import PageWiring from './WiringPages'

function Colour({ code }) {
  const name = decodeColour(code)
  return <span className="wr-colour"><b>{code}</b>{name && <> = {name}</>}</span>
}

function WireDetails({ d, nets, caution, onPin, onJump, onShow }) {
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
      {caution && <p className="wr-note wr-caution">{caution}</p>}
      <p className="wr-note">Lit up from the drawing’s own lines and junction dots. Splices and earths named under “Joins” connect to other wires too: tap one to find them.</p>
    </div>
  )
}

/** Swatch background: the wire's real insulation (main colour with its stripe), or the highlight colour. */
function swatchStyle(code, fallback) {
  if (!code) return { background: fallback }
  const [main, stripe] = insulation(code)
  return { background: stripe ? `linear-gradient(90deg, ${main} 36%, ${stripe} 36% 64%, ${main} 64%)` : main }
}

function PartWires({ d, code, groups, real, caution, onPick, onShow }) {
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
              <span className="wr-swatch" style={real ? swatchStyle(colours[0], '#999') : { background: WIRE_COLOURS[gi % WIRE_COLOURS.length] }} />
              <span>
                <b>{colours.length ? colours.map(c => decodeColour(c) || c).join(' → ') : 'wire'}</b>
                <span className="wr-muted"> {[...ends, ...pins.filter(p => !ends.includes(p))].join(' · ')}</span>
              </span>
            </button></li>
          )
        })}
      </ol>
      <div className="wr-actions"><button type="button" className="btn-secondary" onClick={onShow}>Show all these wires</button></div>
      {caution && <p className="wr-note wr-caution">{caution}</p>}
      <p className="wr-note">{real ? 'Swatches show each wire’s insulation colour (stripe in the middle).' : 'Each wire that ends at this part has its own colour.'} Tap one for its full details.</p>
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

  // ------------------------------------------------------------ real wire colours
  const [coloursOn, setColoursOn] = useState(() => localStorage.getItem('sp-wiring-colours') !== 'off')
  const toggleColours = () => setColoursOn(v => { localStorage.setItem('sp-wiring-colours', v ? 'off' : 'on'); return !v })
  const canPaint = hasRealColours(d)
  const real = canPaint && coloursOn
  const pieces = useMemo(() => (real ? wirePieces(d) : []), [d, real])
  // Mercedes WIS only has facelift (1.6.97+) wiring: say so wherever a colour is shown
  const caution = real && index?.note ? 'Colours come from the facelift wiring and may differ on your car: check the wire before you cut or join it.' : null
  const paint = useMemo(() => (pieces.length ? <WirePaint pieces={pieces} /> : null), [pieces])
  const topText = useMemo(() => (pieces.length ? textOnlyMarkup(d.markup) : null), [d, pieces])

  // ------------------------------------------------------------ overlay
  const overlay = useMemo(() => {
    if (!d) return null
    const parts = []
    // search hits and the selected label, drawn the same way with or without real colours
    function selectionMarks() {
      const parts = []
      const sw = Math.max(0.6, 1.4 / view.s)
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
    }
    if (real) {
      // Real colours: fade everything else and show the chosen wires in their own insulation colour.
      if (nets.length) {
        const lit = new Set(nets)
        parts.push(<rect key="dim" className="wr-dim" x={0} y={0} width={d.w} height={d.h} />)
        const own = pieces.filter(p => lit.has(p.net))
        const painted = new Set(own.map(p => `${p.net}:${p.k}`))
        // bits of a chosen wire with no colour label of their own show as the manual's dark line above the fade
        // (or the plain highlight when none of the chosen wires has a colour label)
        nets.forEach(ni => d.nets[ni]?.r.forEach((r, k) => {
          if (painted.has(`${ni}:${k}`)) return
          const thin = !r[4]
          parts.push(<rect key={`n${ni}-${k}`} className={painted.size ? 'wr-lit wr-lit-ink' : 'wr-lit'} x={r[0] - (thin ? 0.5 : 0.6)} y={r[1] - (thin ? 0.5 : 0.6)}
            width={Math.max(r[2], 0) + (thin ? 1 : 1.2)} height={Math.max(r[3], 0) + (thin ? 1 : 1.2)} />)
        }))
        parts.push(<WirePaint key="litpaint" pieces={own} prefix="lit" />)
      }
      return parts.concat(selectionMarks())
    }
    const colourOf = new Map()
    groups.forEach((g, gi) => g.forEach(ni => { if (!colourOf.has(ni)) colourOf.set(ni, WIRE_COLOURS[gi % WIRE_COLOURS.length]) }))
    if (groups.length) parts.push(<rect key="dim" className="wr-dim" x={0} y={0} width={d.w} height={d.h} />)
    nets.forEach(ni => d.nets[ni]?.r.forEach((r, k) => {
      const thin = !r[4]
      const c = colourOf.get(ni)
      parts.push(<rect key={`n${ni}-${k}`} className={c ? 'wr-lit wr-lit-c' : 'wr-lit'} style={c ? { fill: c } : undefined} x={r[0] - (thin ? 0.9 : 0.6)} y={r[1] - (thin ? 0.9 : 0.6)}
        width={Math.max(r[2], 0) + (thin ? 1.8 : 1.2)} height={Math.max(r[3], 0) + (thin ? 1.8 : 1.2)} />)
    }))
    return parts.concat(selectionMarks())
  }, [d, nets, groups, hits, hitIdx, sel, query, view.s, real, pieces])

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
  if (index.kind === 'pages') return <PageWiring index={index} uid={uid} vehicleId={vid} vehicleName={activeVehicle.name} offline={!!idxRes.offline} />

  const whereEntries = selTok ? locationsFor(splitPin(selTok.t)?.connector || selTok.t, locs) : []
  const panel = sub === 'where' && selTok && whereEntries.length
    ? <WhereItIs code={splitPin(selTok.t)?.connector || selTok.t} entries={whereEntries} uid={uid} vehicleId={vid} onClose={() => setSub('map')} />
    : (
      <>
        {tokenPanel}
        {groups.length > 0 && selTok && <PartWires d={d} code={selTok.t} groups={groups} real={real} caution={caution} onShow={() => focusNets(nets)} onPick={g => { select({ kind: 'net' }, g); focusNets(g) }} />}
        {nets.length > 0 && !groups.length && <WireDetails d={d} nets={nets} caution={caution} onPin={searchFor} onShow={() => focusNets(nets)} onJump={j => {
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
          <button type="button" className="btn-secondary wr-step" onClick={() => zoomBy(1 / 1.5)} aria-label="Zoom out">−</button>
          <button type="button" className="btn-secondary wr-step" onClick={() => zoomBy(1.5)} aria-label="Zoom in">+</button>
          <button type="button" className="btn-secondary" onClick={fit}>Fit</button>
          {canPaint && <button type="button" className={coloursOn ? 'btn-secondary wr-colours on' : 'btn-secondary wr-colours'} aria-pressed={coloursOn} aria-label="Wire colours" onClick={toggleColours}
            title={(coloursOn ? 'Showing real wire colours from the manual. Tap for the plain drawing.' : 'Show real wire colours from the manual') + (index?.note ? ` ${index.note.short}: colours may differ on your car.` : '')}>
            <span className="wr-colours-dot" aria-hidden="true" /><span className="wr-wide">Colours</span>
          </button>}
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
          {d && size.w > 0 && <Viewer d={d} view={view} setView={setView} size={size} paint={paint} overlay={overlay} top={topText} onTap={onTap} />}
        </div>
        {showPanel && <aside className="wr-panel">{panel}</aside>}
      </div>
    </div>
  )
}
