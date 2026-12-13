import { useEffect, useRef, useState } from 'react'
import '../styles/zoom.css'

const LEVELS = [1, 1.5, 2, 3, 4]

// Full-screen picture viewer: zoom with the buttons, double-tap/double-click or pinch
// (the browser's own), drag or scroll to move around. Esc or Close shuts it.
export default function ImageZoom({ src, alt, caption, onClose }) {
  const [level, setLevel] = useState(0)
  const box = useRef(null)
  const drag = useRef(null)
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])
  const zoom = l => setLevel(Math.max(0, Math.min(LEVELS.length - 1, l)))
  const scale = LEVELS[level]
  const onPointerDown = e => {
    if (e.pointerType !== 'mouse' || !box.current) return
    drag.current = { x: e.clientX, y: e.clientY, left: box.current.scrollLeft, top: box.current.scrollTop }
  }
  const onPointerMove = e => {
    if (!drag.current || !box.current) return
    box.current.scrollLeft = drag.current.left - (e.clientX - drag.current.x)
    box.current.scrollTop = drag.current.top - (e.clientY - drag.current.y)
  }
  return (
    <div className="zoom-overlay" role="dialog" aria-modal="true" aria-label={alt || 'Picture'}>
      <div className="zoom-bar">
        <button className="row-btn" onClick={() => zoom(level - 1)} disabled={level === 0} aria-label="Zoom out">−</button>
        <span className="zoom-level">{Math.round(scale * 100)}%</span>
        <button className="row-btn" onClick={() => zoom(level + 1)} disabled={level === LEVELS.length - 1} aria-label="Zoom in">+</button>
        {caption && <span className="zoom-caption">{caption}</span>}
        <button className="row-btn zoom-close" onClick={onClose}>Close</button>
      </div>
      <div className="zoom-box" ref={box} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={() => { drag.current = null }} onPointerLeave={() => { drag.current = null }}>
        <img src={src} alt={alt || ''} style={{ width: `${scale * 100}%` }} draggable={false}
          onDoubleClick={() => zoom(level === LEVELS.length - 1 ? 0 : level + 1)} />
      </div>
    </div>
  )
}
