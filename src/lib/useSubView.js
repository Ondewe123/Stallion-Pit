import { useCallback, useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

// True when there is an earlier entry of this app in the tab's history (React Router keeps its index there).
export const canGoBack = () => (window.history.state?.idx ?? 0) > 0

// A page's sub-views (detail, add, edit…) as browser history entries, so the phone or
// browser Back button, and the page's own "← Back" buttons, return to the screen you were
// just on instead of leaving the page or jumping to its list.
//
// The view stack lives in history state (location.state.viewStack). Leaving a view whose
// entry is in history goes back one step; a page opened straight on a sub-view (from another
// page, or by reload) goes back to wherever you came from.
export function nextViewAction(stack, initial, target, canGoBack) {
  const current = stack.length ? stack[stack.length - 1] : initial
  if (target === current) return { type: 'none' }
  const below = stack.length >= 2 ? stack[stack.length - 2] : initial
  if (stack.length && target === below) {
    return canGoBack ? { type: 'back' } : { type: 'replace', stack: stack.slice(0, -1) }
  }
  if (target === initial) return { type: 'replace', stack: [] }
  return { type: 'push', stack: [...stack, target] }
}

export function useSubView(initial = 'list') {
  const location = useLocation()
  const navigate = useNavigate()
  const stack = Array.isArray(location.state?.viewStack) ? location.state.viewStack : []
  const view = stack.length ? stack[stack.length - 1] : initial

  const latest = useRef(location)
  useEffect(() => { latest.current = location }, [location])

  const setView = useCallback((target, { replace = false } = {}) => {
    const loc = latest.current
    const cur = Array.isArray(loc.state?.viewStack) ? loc.state.viewStack : []
    const to = loc.pathname + loc.search
    if (replace) {
      // Opened from another page: this history entry becomes the sub-view, so Back returns there.
      navigate(to, { replace: true, state: { viewStack: target === initial ? [] : [target] } })
      return
    }
    const action = nextViewAction(cur, initial, target, canGoBack())
    if (action.type === 'back') navigate(-1)
    else if (action.type === 'replace') navigate(to, { replace: true, state: { ...loc.state, viewStack: action.stack } })
    else if (action.type === 'push') navigate(to, { state: { ...loc.state, viewStack: action.stack } })
  }, [initial, navigate])

  return [view, setView]
}

// For "← Back" buttons that lead off the page: back through history when there is an
// in-app page to return to, otherwise to the given fallback route.
export function useBack(fallback) {
  const navigate = useNavigate()
  return useCallback(() => {
    if (canGoBack()) navigate(-1)
    else navigate(fallback, { replace: true })
  }, [navigate, fallback])
}
