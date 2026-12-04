import { describe, expect, it } from 'vitest'
import { drainQueue, enqueue, mergeServerAndQueue, queueKey, queuedRunIds, readQueue, safeStorage } from './tickQueue.js'

function fakeWindow({ throwOnSet = false } = {}) {
  const map = new Map()
  return {
    localStorage: {
      getItem: k => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { if (throwOnSet) throw new Error('QuotaExceeded'); map.set(k, String(v)) },
      removeItem: k => { map.delete(k) },
      get length() { return map.size },
      key: i => [...map.keys()][i] ?? null,
    },
  }
}

const step = (step_no, t, extra = {}) => ({
  kind: 'step', step_no, done_at: '2026-11-14T08:00:00Z', skipped: false, measured_value: null, note: null,
  client_updated_at: t, ...extra,
})

describe('safeStorage', () => {
  it('works with a normal localStorage', () => {
    const s = safeStorage(fakeWindow())
    expect(s.available).toBe(true)
    expect(s.set('a', '1')).toBe(true)
    expect(s.get('a')).toBe('1')
  })

  it('reports unavailable when setItem throws', () => {
    const s = safeStorage(fakeWindow({ throwOnSet: true }))
    expect(s.available).toBe(false)
    expect(s.set('a', '1')).toBe(false)
    expect(s.get('a')).toBe(null)
  })

  it('reports unavailable when there is no localStorage', () => {
    expect(safeStorage({}).available).toBe(false)
  })
})

describe('queue', () => {
  it('uses a key per run', () => {
    expect(queueKey('run-1')).toBe('sp-proc-queue:run-1')
  })

  it('readQueue returns [] on corrupt JSON', () => {
    const s = safeStorage(fakeWindow())
    s.set(queueKey('r'), '{not json')
    expect(readQueue(s, 'r')).toEqual([])
  })

  it('enqueue keeps only the newest entry per step', () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'r', step(1, '2026-11-14T08:00:01Z'))
    enqueue(s, 'r', step(1, '2026-11-14T08:00:02Z', { done_at: null }))
    const { queue: q, persisted } = enqueue(s, 'r', step(1, '2026-11-14T08:00:03Z', { done_at: '2026-11-14T08:00:03Z' }))
    expect(persisted).toBe(true)
    expect(q).toHaveLength(1)
    expect(q[0].done_at).toBe('2026-11-14T08:00:03Z')
    expect(readQueue(s, 'r')).toEqual(q)
  })

  it('older entry does not replace newer', () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'r', step(1, '2026-11-14T08:00:05Z', { note: 'new' }))
    const { queue: q } = enqueue(s, 'r', step(1, '2026-11-14T08:00:01Z', { note: 'old' }))
    expect(q[0].note).toBe('new')
  })
})

describe('enqueue edge cases', () => {
  it('reports persisted=false when storage is blocked', () => {
    const s = safeStorage(fakeWindow({ throwOnSet: true }))
    const res = enqueue(s, 'r', step(1, 't1'))
    expect(res.persisted).toBe(false)
    expect(res.queue).toHaveLength(1)
  })

  it('stamps client_updated_at when missing so a new entry replaces an older one', () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'r', step(1, '2020-01-01T00:00:00Z', { note: 'old' }))
    const { queue } = enqueue(s, 'r', { ...step(1, undefined, { note: 'new' }), client_updated_at: undefined })
    expect(queue[0].note).toBe('new')
    expect(queue[0].client_updated_at).toBeTruthy()
  })
})

describe('queuedRunIds', () => {
  it('lists only runs with waiting entries', () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'run-a', step(1, 't1'))
    enqueue(s, 'run-b', step(1, 't1'))
    s.set('other-key', 'x')
    s.set(queueKey('run-c'), '[]')
    expect(queuedRunIds(s).sort()).toEqual(['run-a', 'run-b'])
  })
})

describe('drainQueue', () => {
  const finish = { kind: 'finish', status: 'done', finished_at: '2026-11-14T09:00:00Z', outcome_note: 'ok', client_updated_at: '2026-11-14T09:00:00Z' }

  it('sends steps in order then finish', async () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'r', finish)
    enqueue(s, 'r', step(3, 't3'))
    enqueue(s, 'r', step(1, 't1'))
    const order = []
    const res = await drainQueue(s, 'r', async e => { order.push(e.kind === 'finish' ? 'finish' : e.step_no); return { error: null } })
    expect(order).toEqual([1, 3, 'finish'])
    expect(res.sent).toBe(3)
    expect(res.remaining).toEqual([])
    expect(readQueue(s, 'r')).toEqual([])
  })

  it('keeps failed and thrown entries', async () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'r', step(1, 't1'))
    enqueue(s, 'r', step(2, 't2'))
    enqueue(s, 'r', step(3, 't3'))
    const res = await drainQueue(s, 'r', async e => {
      if (e.step_no === 2) return { error: { message: 'network' } }
      if (e.step_no === 3) throw new Error('offline')
      return { error: null }
    })
    expect(res.sent).toBe(1)
    expect(res.failed.map(f => f.entry.step_no)).toEqual([2, 3])
    expect(readQueue(s, 'r').map(e => e.step_no)).toEqual([2, 3])
  })

  it('does not send finish while a step failed', async () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'r', step(1, 't1'))
    enqueue(s, 'r', finish)
    const sent = []
    await drainQueue(s, 'r', async e => { sent.push(e.kind); return e.kind === 'step' ? { error: { message: 'x' } } : { error: null } })
    expect(sent).toEqual(['step'])
    expect(readQueue(s, 'r').map(e => e.kind).sort()).toEqual(['finish', 'step'])
  })

  it('does not send finish if a step was queued while sending', async () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'r', step(3, 't3'))
    enqueue(s, 'r', finish)
    const sent = []
    await drainQueue(s, 'r', async e => {
      sent.push(e.kind === 'finish' ? 'finish' : e.step_no)
      if (e.step_no === 3) enqueue(s, 'r', step(5, 't5'))
      return { error: null }
    })
    expect(sent).toEqual([3])
    expect(readQueue(s, 'r').map(e => (e.kind === 'finish' ? 'finish' : String(e.step_no))).sort()).toEqual(['5', 'finish'])
  })

  it('entry replaced during send is not removed', async () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'r', step(1, 't1', { note: 'first' }))
    await drainQueue(s, 'r', async () => {
      enqueue(s, 'r', step(1, 't2', { note: 'second' }))
      return { error: null }
    })
    expect(readQueue(s, 'r')).toHaveLength(1)
    expect(readQueue(s, 'r')[0].note).toBe('second')
  })

  it('duplicate send is harmless', async () => {
    const s = safeStorage(fakeWindow())
    enqueue(s, 'r', step(1, 't1'))
    const ok = async () => ({ error: null })
    expect((await drainQueue(s, 'r', ok)).sent).toBe(1)
    expect((await drainQueue(s, 'r', ok)).sent).toBe(0)
  })

  it('survives a "reload": a fresh storage wrapper over the same window drains what is left', async () => {
    const win = fakeWindow()
    enqueue(safeStorage(win), 'r', step(1, 't1'))
    await drainQueue(safeStorage(win), 'r', async () => ({ error: { message: 'offline' } }))
    const res = await drainQueue(safeStorage(win), 'r', async () => ({ error: null }))
    expect(res.sent).toBe(1)
    expect(readQueue(safeStorage(win), 'r')).toEqual([])
  })
})

describe('mergeServerAndQueue', () => {
  const server = [
    { step_no: 1, step_text_snapshot: 'a', done_at: null, skipped: false, client_updated_at: '2026-11-14T08:00:00Z' },
    { step_no: 2, step_text_snapshot: 'b', done_at: '2026-11-14T08:05:00Z', skipped: false, client_updated_at: '2026-11-14T08:05:00Z' },
  ]

  it('overlays newer queued tick and marks waiting', () => {
    const rows = mergeServerAndQueue(server, [step(1, '2026-11-14T08:10:00Z', { done_at: '2026-11-14T08:10:00Z', note: 'n' })])
    expect(rows[0]).toMatchObject({ step_no: 1, step_text_snapshot: 'a', done_at: '2026-11-14T08:10:00Z', note: 'n', syncState: 'waiting' })
    expect(rows[1].syncState).toBe('saved')
  })

  it('keeps server row when queue is older', () => {
    const rows = mergeServerAndQueue(server, [step(2, '2026-11-14T08:01:00Z', { done_at: null })])
    expect(rows[1]).toMatchObject({ done_at: '2026-11-14T08:05:00Z', syncState: 'saved' })
  })

  it('treats a server row without client time as older than any queued entry', () => {
    const rows = mergeServerAndQueue([{ step_no: 1, step_text_snapshot: 'a', done_at: null, skipped: false, client_updated_at: null }],
      [step(1, '2026-11-14T08:10:00Z')])
    expect(rows[0].syncState).toBe('waiting')
  })
})

describe('isNetworkError', () => {
  it('treats fetch failures and offline as network errors', async () => {
    const { isNetworkError } = await import('./tickQueue.js')
    expect(isNetworkError({ message: 'TypeError: Failed to fetch' }, true)).toBe(true)
    expect(isNetworkError(new TypeError('Load failed'), true)).toBe(true)
    expect(isNetworkError({ message: 'NetworkError when attempting to fetch resource.' }, true)).toBe(true)
    expect(isNetworkError({ message: 'anything' }, false)).toBe(true)
  })
  it('keeps real server errors as errors', async () => {
    const { isNetworkError } = await import('./tickQueue.js')
    expect(isNetworkError({ message: 'new row violates row-level security policy', code: '42501' }, true)).toBe(false)
    expect(isNetworkError(null, true)).toBe(false)
  })
})
