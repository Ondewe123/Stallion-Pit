import { describe, expect, it } from 'vitest'
import { loadSnagRuns, loadSnags, saveSnagRuns, saveSnags } from './snagsCache.js'
import { safeStorage } from './procedures/tickQueue.js'

function fakeWindow() {
  const map = new Map()
  return { localStorage: {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: k => { map.delete(k) },
  } }
}

describe('snagsCache', () => {
  it('round-trips snags and runs per vehicle', () => {
    const s = safeStorage(fakeWindow())
    expect(saveSnags(s, 'v1', [{ id: 'a' }])).toBe(true)
    saveSnagRuns(s, 'v1', { a: [{ id: 'r1' }] })
    expect(loadSnags(s, 'v1')).toEqual([{ id: 'a' }])
    expect(loadSnagRuns(s, 'v1')).toEqual({ a: [{ id: 'r1' }] })
    expect(loadSnags(s, 'v2')).toBe(null)
  })

  it('returns null for missing, corrupt or wrong-shaped data', () => {
    const w = fakeWindow(); const s = safeStorage(w)
    w.localStorage.setItem('sp-snags:v1', '{not json')
    w.localStorage.setItem('sp-snag-runs:v1', '[1,2]')
    expect(loadSnags(s, 'v1')).toBe(null)
    expect(loadSnagRuns(s, 'v1')).toBe(null)
    expect(loadSnags(s, null)).toBe(null)
    expect(loadSnags(undefined, 'v1')).toBe(null)
  })

  it('does nothing without storage', () => {
    expect(saveSnags(safeStorage({}), 'v1', [])).toBe(false)
  })
})

describe('withQueuedRuns', () => {
  it('adds a queued run missing from the saved list, from the runner copy', async () => {
    const { withQueuedRuns, runCacheKey } = await import('./snagsCache.js')
    const w = fakeWindow(); const s = safeStorage(w)
    w.localStorage.setItem(runCacheKey('r2'), JSON.stringify({ run: { id: 'r2', snag_id: 'a', status: 'active', procedures: { title: 'T' }, procedure_run_steps: [{ done_at: 'x' }] } }))
    const out = withQueuedRuns({ a: [{ id: 'r1' }] }, s, ['r1', 'r2', 'r3'])
    expect(out.a.map(r => r.id)).toEqual(['r2', 'r1'])
    expect(out.a[0].procedures.title).toBe('T')
  })
  it('returns the same map when nothing is missing', async () => {
    const { withQueuedRuns } = await import('./snagsCache.js')
    const map = { a: [{ id: 'r1' }] }
    expect(withQueuedRuns(map, safeStorage(fakeWindow()), ['r1'])).toBe(map)
  })
})
