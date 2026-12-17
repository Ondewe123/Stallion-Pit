// Wiring map: pure helpers for the joined ElsaWin current-flow diagrams.
// The diagram data itself is VW copyright and lives only in the private `manual-pages`
// bucket; nothing here knows any circuit, it only reads the built JSON:
//   { w, h, markup, tokens:[{t,x,y,k,p}], tracks:{n:x}, refs:[{x,y,to,from,mate,net}],
//     legend:[{title, items:[{code,desc,loc}]}], nets:[{r:[[x,y,w,h,thick]], ends, labels, splices}], diffs }

export const COLOURS = {
  ws: 'white', sw: 'black', ro: 'red', rt: 'red', br: 'brown', gn: 'green', bl: 'blue',
  gr: 'grey', li: 'purple', vi: 'purple', ge: 'yellow', or: 'orange', rs: 'pink', nf: 'natural (uncoloured)',
}

const COLOUR_RE = /^([a-z]{2})(?:\/([a-z]{2}))?$/

/** 'br/gr' -> 'brown with grey stripe'; 'sw' -> 'black'. null if not a VW colour code. */
export function decodeColour(code) {
  const m = COLOUR_RE.exec(String(code || '').trim())
  if (!m || !COLOURS[m[1]] || (m[2] && !COLOURS[m[2]])) return null
  return m[2] ? `${COLOURS[m[1]]} with ${COLOURS[m[2]]} stripe` : COLOURS[m[1]]
}

/** '0,35' -> '0.35 mm²' */
export function decodeSize(code) {
  const m = /^(\d+),(\d+)$/.exec(String(code || '').trim())
  return m ? `${m[1]}.${m[2]} mm²` : null
}

/** 'T11c/7' -> { connector: 'T11c', pin: '7' } */
export function splitPin(code) {
  const m = /^(T\d+[a-z]*)\/(\d+[a-z]?)$/.exec(String(code || '').trim())
  return m ? { connector: m[1], pin: m[2] } : null
}

const norm = s => String(s || '').toUpperCase().replace(/\s+/g, '')

/** Nearest track number printed along the bottom of the sheets. */
export function trackAt(d, x) {
  let best = null, bd = Infinity
  for (const [n, tx] of Object.entries(d?.tracks || {})) {
    const dd = Math.abs(tx - x)
    if (dd < bd) { bd = dd; best = Number(n) }
  }
  return best
}

/** Nearest row letter (Mercedes WIS sheets have lettered rows down the side). */
export function rowAt(d, y) {
  let best = null, bd = Infinity
  for (const [r, ry] of Object.entries(d?.rows || {})) {
    const dd = Math.abs(ry - y)
    if (dd < bd) { bd = dd; best = r }
  }
  return best
}

/** Where a point is on the sheet, in the manual's own words: WIS grid square "17K", or ElsaWin track + page. */
export function placeLabel(d, x, y, page) {
  if (d?.rows && Object.keys(d.rows).length) return `grid ${trackAt(d, x) ?? ''}${rowAt(d, y) ?? ''}`
  return `track ${trackAt(d, x)} · page ${d?.no}/${d?.legend?.[page]?.pg ?? (page ?? 0) + 1}`
}

/** Search codes and pins: 'T11c' finds every T11c/n, 'J687' the control unit and its labels, '0,35' sizes. */
// Everyday names mapped to the words VW uses in its legends.
const NAME_SYNONYMS = [
  [/\bthrottle body\b/g, 'throttle valve'],
  [/\bmaf\b|\bmass air ?flow\b/g, 'air mass'],
  [/\bo2 sensor\b|\boxygen sensor\b/g, 'lambda probe'],
  [/\bcoolant temp(erature)? sensor\b/g, 'coolant temperature sender'],
  [/\bpedal\b/g, 'accelerator'],
  [/\becu\b|\becm\b/g, 'control unit'],
  [/\bplug\b/g, 'connector'],
  [/\bsensor\b/g, 'sen'],
]

function nameWords(query) {
  let q = String(query || '').toLowerCase().trim()
  for (const [re, to] of NAME_SYNONYMS) q = q.replace(re, to)
  return q.split(/[^a-z0-9]+/).filter(w => w.length >= 2)
}

/** Legend items whose description holds every word of the query (word starts). */
export function searchNames(d, query) {
  const words = nameWords(query)
  if (!d?.legend || !words.length || !/[a-z]{3}/i.test(query)) return []
  const out = new Map()
  d.legend.forEach((pg, page) => pg.items.forEach(it => {
    const desc = ' ' + it.desc.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
    if (words.every(w => desc.includes(' ' + w)) && !out.has(it.code)) out.set(it.code, { code: it.code, desc: it.desc, page })
  }))
  return [...out.values()]
}

/** Name matches on the other diagrams, from index.json (names: [[code, desc]]). */
export function searchOtherDiagrams(index, query, currentNo) {
  const words = nameWords(query)
  if (!index?.diagrams || !words.length) return []
  const q = norm(query)
  const out = []
  for (const dg of index.diagrams) {
    if (dg.no === currentNo || !dg.names) continue
    const found = dg.names.filter(([code, desc]) => {
      if (norm(code) === q) return true
      if (!/[a-z]{3}/i.test(query)) return false
      const t = ' ' + desc.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
      return words.every(w => t.includes(' ' + w))
    })
    if (found.length) out.push({ no: dg.no, label: dg.label, found: found.slice(0, 6), more: Math.max(0, found.length - 6) })
  }
  return out
}

export function searchTokens(d, query, limit = 200) {
  const q = norm(query)
  if (!q || !d) return []
  const rank = { part: 0, pin: 1, label: 2, colour: 3, size: 4 }
  const hits = []
  d.tokens.forEach((t, i) => {
    const s = norm(t.t)
    let score = null
    if (s === q) score = 0
    else if (t.k === 'pin' && s.startsWith(q.endsWith('/') ? q : q + '/')) score = 1
    else if (q.length >= 2 && s.startsWith(q)) score = 2
    else if (q.length >= 3 && s.includes(q)) score = 3
    if (score === null) return
    hits.push({ i, t: t.t, k: t.k, x: t.x, y: t.y, page: t.p, track: trackAt(d, t.x), score })
  })
  // Search by name: "throttle", "ignition coil", "brake light switch".
  const names = searchNames(d, query)
  if (names.length) {
    const byCode = new Map(names.map(n => [n.code, n]))
    const seen = new Set(hits.map(h => h.i))
    d.tokens.forEach((t, i) => {
      const n = byCode.get(t.t)
      if (!n || seen.has(i)) return
      hits.push({ i, t: t.t, k: t.k, x: t.x, y: t.y, page: t.p, track: trackAt(d, t.x), score: 4, name: n.desc })
    })
  }
  hits.sort((a, b) => a.score - b.score || (rank[a.k] ?? 9) - (rank[b.k] ?? 9) || a.x - b.x || a.y - b.y)
  return hits.slice(0, limit)
}

/** Legend line for a code, preferring the sheet the tap was on. */
export function legendFor(d, code, page) {
  if (!d?.legend) return null
  const pages = page != null && d.legend[page] ? [d.legend[page], ...d.legend] : d.legend
  for (const p of pages) {
    const it = p.items.find(x => x.code === code)
    if (it) return it
  }
  return null
}

function distToRect(x, y, r) {
  const cx = Math.min(Math.max(x, r[0]), r[0] + r[2])
  const cy = Math.min(Math.max(y, r[1]), r[1] + r[3])
  return Math.hypot(cx - x, cy - y)
}

/** Net whose drawn wire passes within tol of (x,y), or -1. */
export function netAt(d, x, y, tol = 3) {
  let best = -1, bd = tol
  d?.nets?.forEach((n, i) => {
    for (const r of n.r) {
      const dd = distToRect(x, y, r)
      if (dd <= bd) { bd = dd; best = i }
    }
  })
  return best
}

/** Net that a printed pin / colour label belongs to (the wire it is written beside). */
export function netForToken(d, tok) {
  if (!tok || !d) return -1
  if (tok.k === 'pin' || tok.k === 'colour' || tok.k === 'size') {
    // labels sit just left of / beside the wire they describe; WIS writes sideways labels
    // along the wire, sometimes past the end stroke, so allow a longer reach for those
    let best = -1, bd = tok.r ? 26 : 12
    d.nets.forEach((n, i) => {
      if (!n.labels?.includes(tok.t)) return
      for (const r of n.r) {
        const dd = distToRect(tok.x, tok.y, r)
        if (dd < bd) { bd = dd; best = i }
      }
    })
    if (best >= 0) return best
  }
  return -1
}

/**
 * What did a tap at (x,y) hit? Order: boxed track reference, printed text, wire.
 * tol is in diagram units (callers convert a finger-sized radius by the zoom).
 */
export function hitTest(d, x, y, tol = 6) {
  if (!d) return null
  let ref = null, rd = tol
  d.refs?.forEach((r, i) => {
    const dd = Math.hypot(r.x - x, r.y - 2 - y)
    if (dd < rd) { rd = dd; ref = i }
  })
  if (ref !== null) return { type: 'ref', ref }
  let tok = null, td = tol
  d.tokens.forEach((t, i) => {
    if (t.k === 'label' && /^\d+$/.test(t.t)) return  // bare numbers: pin numbers on parts, not worth a panel
    const cx = t.x + (t.big ? 4 : 3) * Math.min(t.t.length, 6) / 2
    const dd = Math.hypot(cx - x, t.y - 2 - y)
    if (dd < td) { td = dd; tok = i }
  })
  const net = netAt(d, x, y, tol / 2)
  if (tok !== null && (net < 0 || td < tol * 0.7)) return { type: 'token', token: tok }
  if (net >= 0) return { type: 'net', net }
  if (tok !== null) return { type: 'token', token: tok }
  return null
}

/** Every net reached from `start` through boxed "continues at track N" references (both directions). */
export function linkedNets(d, start) {
  if (start < 0 || !d) return []
  const seen = new Set([start]), queue = [start]
  while (queue.length) {
    const n = queue.shift()
    for (const r of d.refs || []) {
      if (r.net !== n || r.mate == null) continue
      const m = d.refs[r.mate]?.net
      if (m != null && m >= 0 && !seen.has(m)) { seen.add(m); queue.push(m) }
    }
  }
  return [...seen]
}

/** Human summary of a wire: colours, sizes, pins it passes through, what is at its ends, splices, jumps. */
export function netInfo(d, ni) {
  const n = d?.nets?.[ni]
  if (!n) return null
  const labels = n.labels || []
  const colours = labels.filter(l => decodeColour(l))
  const sizes = labels.filter(l => decodeSize(l))
  const pins = labels.filter(l => splitPin(l))
  const ends = [...new Set((n.ends || []).map(e => e.at).filter(Boolean))]
  const jumps = (d.refs || []).filter(r => r.net === ni).map(r => ({ from: r.from, to: r.to, mate: r.mate }))
  const xs = n.r.map(r => r[0])
  return {
    colours, sizes, pins, ends, splices: n.splices || [], jumps,
    tracks: [trackAt(d, Math.min(...xs)), trackAt(d, Math.max(...xs))],
  }
}

const ownerCache = new WeakMap()
const partCentre = t => [t.x + Math.min(t.t.length, 6) * 3, t.y - 3]

/** For each part label, the coloured wires whose drawn end is closer to it than to any other part. */
function wireOwners(d, radius) {
  const hit = ownerCache.get(d)
  if (hit && hit.radius === radius) return hit.map
  const parts = []
  d.tokens.forEach((t, i) => { if (t.k === 'part' && !/^T\d/.test(t.t)) parts.push([i, ...partCentre(t)]) })
  const map = new Map()
  d.nets.forEach((n, ni) => {
    if (!(n.labels || []).some(l => decodeColour(l))) return
    for (const e of n.ends || []) {
      if (e.x == null || /^T\d/.test(e.at || '')) continue
      let best = -1, bd = radius
      for (const [pi, px, py] of parts) {
        const dd = Math.hypot(e.x - px, e.y - py)
        if (dd < bd) { bd = dd; best = pi }
      }
      if (best < 0) continue
      if (!map.has(best)) map.set(best, new Set())
      map.get(best).add(ni)
    }
  })
  ownerCache.set(d, { radius, map })
  return map
}

/** Wires that end at a part (its own pins), left to right. */
export function componentNets(d, ti, radius = 60) {
  if (!d?.tokens?.[ti]) return []
  const own = wireOwners(d, radius).get(ti)
  if (!own) return []
  const minX = ni => Math.min(...d.nets[ni].r.map(r => r[0]))
  return [...own].sort((a, b) => minX(a) - minX(b))
}

/** Box around a part's label and the ends of its own wires, for zooming to the part. */
export function partBox(d, ti, nets, near = 100) {
  const t = d?.tokens?.[ti]
  if (!t) return null
  const [cx, cy] = partCentre(t)
  let x0 = t.x, y0 = t.y - 10, x1 = t.x + t.t.length * 6, y1 = t.y + 2
  const add = (x, y) => {
    if (Math.hypot(x - cx, y - cy) > near) return
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
  }
  for (const ni of nets || []) {
    for (const e of d.nets[ni]?.ends || []) if (e.x != null) add(e.x, e.y)
    for (const r of d.nets[ni]?.r || []) { add(r[0], r[1]); add(r[0] + r[2], r[1] + r[3]) }
  }
  return { x0, y0, x1, y1 }
}

/** Distinct colours for wires lit at the same time (readable on the white sheet). */
export const WIRE_COLOURS = ['#ff5a00', '#0a7cff', '#12a150', '#d1189b', '#8a5cf6', '#c99700', '#00a3b4', '#e11d48']

/** Bounding box of a set of nets (for zooming to a whole wire). */
export function netsBox(d, nets) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const ni of nets) for (const r of d.nets[ni]?.r || []) {
    x0 = Math.min(x0, r[0]); y0 = Math.min(y0, r[1]); x1 = Math.max(x1, r[0] + r[2]); y1 = Math.max(y1, r[1] + r[3])
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null
}

// ------------------------------------------------------------------ view (pan / zoom)
// view = { s, tx, ty }: screen = diagram * s + t

export const MIN_ZOOM_FACTOR = 0.9   // relative to fit-height
export const MAX_SCALE = 14

export function fitHeight(d, vw, vh) {
  const s = vh / d.h
  return { s, tx: 0, ty: (vh - d.h * s) / 2 }
}

export function clampView(view, d, vw, vh) {
  const minS = Math.min(vw / d.w, vh / d.h) * MIN_ZOOM_FACTOR
  const s = Math.min(Math.max(view.s, minS), MAX_SCALE)
  const w = d.w * s, h = d.h * s
  const slack = 40
  const tx = w + 2 * slack <= vw ? (vw - w) / 2 : Math.min(slack, Math.max(vw - w - slack, view.tx))
  const ty = h + 2 * slack <= vh ? (vh - h) / 2 : Math.min(slack, Math.max(vh - h - slack, view.ty))
  return { s, tx, ty }
}

/** Zoom by factor keeping screen point (cx,cy) fixed. */
export function zoomAt(view, factor, cx, cy) {
  const s = view.s * factor
  return { s, tx: cx - (cx - view.tx) * factor, ty: cy - (cy - view.ty) * factor }
}

/** View that centres diagram point (x,y) at scale s. */
export function centreOn(x, y, vw, vh, s) {
  return { s, tx: vw / 2 - x * s, ty: vh / 2 - y * s }
}

export function toDiagram(view, sx, sy) {
  return { x: (sx - view.tx) / view.s, y: (sy - view.ty) / view.s }
}

// ------------------------------------------------------------------ fitting locations
/** Where is this part? Entries from ElsaWin's Fitting Locations pages (801-806). */
export function locationsFor(code, locs) {
  if (!code || !locs?.codes) return []
  const keys = [code, code.replace(/^(\d+)$/, '$1')]
  const refs = keys.flatMap(k => locs.codes[k] || [])
  const out = []
  for (const [no, sub, idx] of refs) {
    const page = locs.pages.find(p => p.no === no)
    const s = page?.subs.find(x => x.sub === sub)
    const item = s?.items[idx]
    if (!item) continue
    out.push({
      page: no, pageTitle: page.title, sub, item,
      overview: s.imgs,
      details: item.goto.map(g => page.subs.find(x => x.sub === g)).filter(Boolean),
    })
  }
  return out
}

// ------------------------------------------------------------ real wire colours
/** Screen colours for the VW insulation codes. */
export const INSULATION = {
  sw: '#151515', ws: '#ffffff', ro: '#e0201b', rt: '#e0201b', br: '#7a4a1e', gn: '#1f9a3a', bl: '#1f5fd6',
  gr: '#8c8c8c', li: '#8a3fd1', vi: '#8a3fd1', ge: '#f5d000', or: '#ff8a00', rs: '#ff8fc2', nf: '#e9e2cc',
}

/** 'br/bl' -> ['#7a4a1e', '#1f5fd6'] (main colour, stripe); 'sw' -> ['#151515', null]. */
export function insulation(code) {
  const [a, b] = String(code || '').split('/')
  return [INSULATION[a] || '#999999', b ? INSULATION[b] || '#999999' : null]
}

const rectDist = (px, py, r) => Math.hypot(Math.max(r[0] - px, 0, px - (r[0] + r[2])), Math.max(r[1] - py, 0, py - (r[1] + r[3])))
const touching = (a, b, e = 0.6) => !(a[0] > b[0] + b[2] + e || b[0] > a[0] + a[2] + e || a[1] > b[1] + b[3] + e || b[1] > a[1] + a[3] + e)

/** True when the diagram prints wire colour codes we can paint (VW strips and Mercedes WIS sheets). */
export function hasRealColours(d) {
  return !!(d?.tokens?.some(t => t.k === 'colour' && decodeColour(t.t)) && d.nets?.length)
}

/** Mercedes WIS sheets print their labels sideways, set into a gap in the wire they name. */
const isWis = d => d.tokens.some(t => t.r)

const piecesCache = new WeakMap()

/**
 * Each drawn wire piece with the insulation colour printed beside it in the manual:
 * [{ net, k (rect index in the net), r:[x,y,w,h], code }]. Upright wires are cut where they pass an in-line connector
 * (its pin label sits just right of the wire), because the colour often changes there.
 * Each colour label paints the nearest piece; the colour then runs along touching pieces of
 * the same wire, but never across such a cut. Pieces no label reaches are left out (the
 * manual's own black line shows).
 */
export function wirePieces(d) {
  if (!hasRealColours(d)) return []
  const hit = piecesCache.get(d)
  if (hit) return hit
  if (isWis(d)) return cachePieces(d, wisPieces(d))
  const pins = d.tokens.filter(t => t.k === 'pin')
  const segs = []
  let parent = 0
  d.nets.forEach((n, net) => n.r.forEach((r, k) => {
    parent++
    const [x, y, w, h, thick] = r
    const cuts = []
    if (thick && h > w) {
      for (const t of pins) {
        const cy = t.y - 3.5, gap = t.x - (x + w)
        if (gap >= -1 && gap <= 16 && cy > y + 4 && cy < y + h - 4) cuts.push(Math.round(cy * 10) / 10)
      }
    }
    const ys = [y, ...[...new Set(cuts)].sort((a, b) => a - b), y + h]
    for (let i = 0; i + 1 < ys.length; i++) segs.push({ net, k, r: [x, ys[i], w, ys[i + 1] - ys[i]], thick: !!thick, parent, code: null })
  }))
  const byNet = new Map()
  segs.forEach(s => { if (!byNet.has(s.net)) byNet.set(s.net, []); byNet.get(s.net).push(s) })
  for (const t of d.tokens) {
    if (t.k !== 'colour' || !decodeColour(t.t)) continue
    const cx = t.x + t.t.length * 1.6, cy = t.y - 2
    let best = null, bd = 9
    for (const s of segs) {
      const dd = rectDist(cx, cy, s.r) + (s.thick ? 0 : 3)
      if (dd < bd) { bd = dd; best = s }
    }
    if (best) best.code = t.t
  }
  // run each colour along its wire, nearest label first, stopping at connector cuts
  const queue = segs.filter(s => s.code)
  for (let qi = 0; qi < queue.length; qi++) {
    const a = queue[qi]
    for (const b of byNet.get(a.net)) {
      if (!b.code && b.parent !== a.parent && touching(a.r, b.r)) { b.code = a.code; queue.push(b) }
    }
  }
  // short stubs cut off by a pin label at a module (no label of their own) keep the colour they were cut from
  for (let pass = 0; pass < 3; pass++) for (const b of segs) {
    if (b.code) continue
    const a = byNet.get(b.net).find(s => s.code && s.parent === b.parent && touching(s.r, b.r))
    if (a) b.code = a.code
  }
  return cachePieces(d, segs.filter(s => s.thick && s.code).map(({ net, k, r, code }) => ({ net, k, r, code })))
}

function cachePieces(d, out) {
  piecesCache.set(d, out)
  return out
}

/** Spread each seeded colour along touching lines of the same wire, nearest label first. */
function spread(segs) {
  const byNet = new Map()
  segs.forEach(s => { if (!byNet.has(s.net)) byNet.set(s.net, []); byNet.get(s.net).push(s) })
  const queue = segs.filter(s => s.code)
  for (let qi = 0; qi < queue.length; qi++) {
    const a = queue[qi]
    for (const b of byNet.get(a.net)) if (!b.code && touching(a.r, b.r)) { b.code = a.code; queue.push(b) }
  }
}

/**
 * Mercedes WIS: wires are drawn as plain lines and each colour code sits sideways in a gap of
 * its wire, so the label paints the upright lines on both sides of that gap. Connector and
 * splice boxes (drawn as small squares) are not painted.
 */
function wisPieces(d) {
  const segs = []
  d.nets.forEach((n, net) => n.r.forEach((r, k) => {
    if (r[2] > 0.3 && r[3] > 0.3) return
    segs.push({ net, k, r: r.slice(0, 4), code: null })
  }))
  for (const t of d.tokens) {
    if (t.k !== 'colour' || !decodeColour(t.t)) continue
    const cx = t.x + 1.5 * Math.min(t.t.length, 6), cy = t.y - 2
    const upright = segs.filter(s => s.r[2] <= 0.3 && Math.abs(s.r[0] - cx) < 2.5)
    const gap = s => Math.max(s.r[1] - cy, 0, cy - (s.r[1] + s.r[3]))
    let best = null
    for (const s of upright) if (gap(s) < 28 && (!best || gap(s) < gap(best))) best = s
    if (!best) {
      for (const s of segs) if (rectDist(cx, cy, s.r) < 5 && (!best || rectDist(cx, cy, s.r) < rectDist(cx, cy, best.r))) best = s
      if (best) best.code = t.t
      continue
    }
    // both ends of the gap: the nearest line above and below the label (often two separate
    // drawn wires, since the label breaks the line)
    for (const side of [-1, 1]) {
      let pick = null
      for (const s of upright) {
        if (gap(s) >= 28) continue
        const above = s.r[1] + s.r[3] <= cy + 0.5
        if ((side < 0) !== above) continue
        if (!pick || gap(s) < gap(pick)) pick = s
      }
      if (pick) pick.code = t.t
    }
  }
  spread(segs)
  return segs.filter(s => s.code).map(({ net, k, r, code }) => ({ net, k, r, code }))
}

/** The diagram's labels alone (no lines or symbols), to draw again above the painted wires. */
export function textOnlyMarkup(markup) {
  return String(markup || '')
    .replace(/<defs\b[\s\S]*?<\/defs>/g, '')
    .replace(/<(path|use|rect|circle|ellipse|line|polyline|polygon|image)\b[^>]*\/>/g, '')
    .replace(/<(path|use|rect|circle|ellipse|line|polyline|polygon|image)\b[^>]*>[\s\S]*?<\/\1>/g, '')
}
