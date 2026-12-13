import { useEffect, useState } from 'react'

// Size of an element that may mount later (callback ref), kept current with ResizeObserver.
export function useSize() {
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
