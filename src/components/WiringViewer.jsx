// Pan/zoom canvas shared by the wiring views (VW current-flow strips and page pictures).
import { memo, useEffect, useRef } from 'react'
import { clampView, insulation, toDiagram, zoomAt } from '../lib/wiring/model'

const FINGER = 14 // px: how close a tap must be to a wire or label

// The diagram drawing itself: set once per diagram, never re-rendered while panning.
const Markup = memo(function Markup({ html }) {
  return <g dangerouslySetInnerHTML={{ __html: html }} />
})

/**
 * Wire pieces painted in their insulation colour: a dark edge (so white and yellow show on the
 * paper), the main colour, and a stripe running along the wire for two-colour codes.
 */
export const WirePaint = memo(function WirePaint({ pieces, prefix = 'p' }) {
  const edge = [], body = []
  pieces.forEach(({ r, code }, i) => {
    const [x, y, w, h] = r, pad = 0.9
    const X = x - pad, Y = y - pad, W = Math.max(w, 0) + 2 * pad, H = Math.max(h, 0) + 2 * pad
    const [main, stripe] = insulation(code)
    edge.push(<rect key={i} x={X - 0.45} y={Y - 0.45} width={W + 0.9} height={H + 0.9} />)
    body.push(<rect key={`${i}m`} x={X} y={Y} width={W} height={H} fill={main} />)
    if (stripe) body.push(H >= W
      ? <rect key={`${i}s`} x={X + W * 0.36} y={Y} width={W * 0.28} height={H} fill={stripe} />
      : <rect key={`${i}s`} x={X} y={Y + H * 0.36} width={W} height={H * 0.28} fill={stripe} />)
  })
  return <g className="wr-paint" data-layer={prefix}><g className="wr-paint-edge">{edge}</g><g>{body}</g></g>
})


export function Viewer({ d, view, setView, size, paint, overlay, top, onTap, label }) {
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
      onTap?.(pt.x, pt.y, FINGER / viewRef.current.s)
    }
    if (pointers.current.size === 0) gesture.current = null
    else if (pointers.current.size === 1) {
      const only = [...pointers.current.values()][0]
      gesture.current = { kind: 'pan', start: only, last: only, moved: 99, t: 0 }
    }
  }

  return (
    <svg ref={ref} className="wr-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      role="img" aria-label={label || 'Wiring diagram. Drag to move, pinch or scroll to zoom, tap a wire or code.'}>
      <style>{'.wr-canvas text{font-family:Arial,Helvetica,sans-serif;font-size:6px;fill:#000;stroke:#000;stroke-width:.1}'}</style>
      <g transform={`translate(${view.tx} ${view.ty}) scale(${view.s})`}>
        <rect x="0" y="0" width={d.w} height={d.h} fill="#fff" />
        <Markup html={d.markup} />
        {paint}
        {overlay}
        {top && <g className="wr-toptext"><Markup html={top} /></g>}
      </g>
    </svg>
  )
}

