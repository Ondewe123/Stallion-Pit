import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { encodeFocus, procedureViewKey } from './manualRefs'

// Where a reference link goes. Every link is a new history entry, so the phone, browser or app
// Back returns to the exact place it was tapped (scroll is kept per entry).
export function useRefNavigate(from) {
  const navigate = useNavigate()
  const location = useLocation()
  return useCallback((link, { selfRun = false } = {}) => {
    const refFrom = from || 'the plan'
    if (link.to === 'ipc') {
      const items = (link.items || []).length ? `&items=${link.items.join(',')}` : ''
      navigate(`/ipc?d=${link.group}-${link.sub}${items}`, { state: { refFrom } })
      return
    }
    if (selfRun && link.self) {
      // Own steps inside a running job: stay on the run and jump to them.
      navigate(location.pathname + location.search, { state: { focus: encodeFocus(link.focus), refFrom } })
      return
    }
    const key = procedureViewKey(link.id, link.focus)
    const onProcedures = location.pathname === '/procedures'
    const stack = onProcedures && Array.isArray(location.state?.viewStack) ? location.state.viewStack : []
    navigate('/procedures', { state: { ...(onProcedures ? location.state : {}), viewStack: [...stack, key], refFrom } })
  }, [from, location, navigate])
}

