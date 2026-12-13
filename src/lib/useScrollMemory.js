import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

// Remembers the scroll position of each history entry, so going Back lands where you were.
// The app scrolls inside .main-content on desktop and the window on phones; both are kept.
const KEY = 'sp.scroll'
const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || '{}') } catch { return {} } }
const write = map => { try { sessionStorage.setItem(KEY, JSON.stringify(map)) } catch { /* ignore */ } }

export function useScrollMemory(containerRef) {
  const location = useLocation()
  const positions = useRef(read())
  const current = useRef(location.key)

  // Track the live position for the entry on screen.
  useEffect(() => {
    const el = containerRef.current
    // A scroll caused by the page changing height (e.g. a list being swapped for a detail view)
    // is not the reader's position: skip it, or it would overwrite the spot we want to return to.
    // Only a shrink can clamp: a single jump to the end of a page that just grew (e.g. scrolling
    // to a referenced step) is a real position and is kept.
    let lastMain = 0
    let lastDoc = 0
    const save = () => {
      const mainH = el?.scrollHeight || 0
      const docH = document.documentElement.scrollHeight
      const changed = mainH < lastMain || docH < lastDoc
      lastMain = mainH
      lastDoc = docH
      const atEnd = el
        ? el.scrollTop >= el.scrollHeight - el.clientHeight - 1 && window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 1
        : window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 1
      if (changed && atEnd) return // the browser clamped the position because the content got shorter
      positions.current[current.current] = { main: el?.scrollTop || 0, win: window.scrollY || 0 }
    }
    el?.addEventListener('scroll', save, { passive: true })
    window.addEventListener('scroll', save, { passive: true })
    const persist = () => write(positions.current)
    window.addEventListener('pagehide', persist)
    return () => {
      el?.removeEventListener('scroll', save)
      window.removeEventListener('scroll', save)
      window.removeEventListener('pagehide', persist)
    }
  }, [containerRef])

  // On every navigation: restore the saved spot (waiting up to ~1.5 s for the list to load), or go to the top.
  useLayoutEffect(() => {
    current.current = location.key
    write(positions.current)
    const el = containerRef.current
    const saved = positions.current[location.key]
    if (!saved) {
      if (el) el.scrollTop = 0
      window.scrollTo(0, 0)
      return
    }
    let tries = 0
    let frame
    const apply = () => {
      if (el) el.scrollTop = saved.main
      window.scrollTo(0, saved.win)
      const mainOk = !el || Math.abs(el.scrollTop - saved.main) < 2
      const winOk = Math.abs(window.scrollY - saved.win) < 2
      if ((!mainOk || !winOk) && tries++ < 90) frame = requestAnimationFrame(apply)
    }
    apply()
    return () => cancelAnimationFrame(frame)
  }, [location.key, containerRef])
}
