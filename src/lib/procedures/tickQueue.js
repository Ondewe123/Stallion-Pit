// Offline-safe tick queue for procedure runs — pure apart from the injected storage.
// Spec §6.5. Every tick goes to localStorage first, then is sent; nothing is removed
// from the queue until the server accepted that exact entry.

const PREFIX = 'sp-proc-queue:'

export function queueKey(runId) {
  return PREFIX + runId
}

// Feature-detected, never-throwing localStorage wrapper (private Safari can refuse it).
export function safeStorage(win = globalThis) {
  let ls = null
  try {
    const candidate = win?.localStorage
    if (candidate) {
      const probe = '__sp_probe__'
      candidate.setItem(probe, '1')
      candidate.removeItem(probe)
      ls = candidate
    }
  } catch {
    ls = null
  }
  return {
    available: Boolean(ls),
    get(key) {
      if (!ls) return null
      try { return ls.getItem(key) } catch { return null }
    },
    set(key, value) {
      if (!ls) return false
      try { ls.setItem(key, value); return true } catch { return false }
    },
    remove(key) {
      if (!ls) return
      try { ls.removeItem(key) } catch { /* ignore */ }
    },
    keys() {
      if (!ls) return []
      try {
        const out = []
        for (let i = 0; i < ls.length; i++) out.push(ls.key(i))
        return out.filter(Boolean)
      } catch { return [] }
    },
  }
}

// Run ids that still have entries waiting on this device.
export function queuedRunIds(storage) {
  return (storage.keys ? storage.keys() : [])
    .filter(k => k.startsWith(PREFIX))
    .map(k => k.slice(PREFIX.length))
    .filter(id => readQueue(storage, id).length > 0)
}

// Compare two timestamps: real dates by time, anything else as text.
export function isNewer(a, b) {
  if (!a) return false
  if (!b) return true
  const ta = Date.parse(a)
  const tb = Date.parse(b)
  if (Number.isFinite(ta) && Number.isFinite(tb)) return ta > tb
  return String(a) > String(b)
}

const entryKey = e => (e.kind === 'finish' ? 'finish' : `step:${e.step_no}`)

export function readQueue(storage, runId) {
  const raw = storage.get(queueKey(runId))
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeQueue(storage, runId, queue) {
  if (queue.length === 0) { storage.remove(queueKey(runId)); return true }
  return storage.set(queueKey(runId), JSON.stringify(queue))
}

// Returns { queue, persisted }. persisted=false means the phone could NOT keep the entry
// (storage blocked or full) - the caller must send it directly and show the result.
export function enqueue(storage, runId, entry) {
  const stamped = entry.client_updated_at ? entry : { ...entry, client_updated_at: new Date().toISOString() }
  const queue = readQueue(storage, runId)
  const key = entryKey(stamped)
  const idx = queue.findIndex(e => entryKey(e) === key)
  if (idx === -1) queue.push(stamped)
  else if (!isNewer(queue[idx].client_updated_at, stamped.client_updated_at)) queue[idx] = stamped
  const persisted = writeQueue(storage, runId, queue)
  return { queue, persisted }
}

function removeIfUnchanged(storage, runId, sent) {
  const queue = readQueue(storage, runId)
  const key = entryKey(sent)
  const next = queue.filter(e => !(entryKey(e) === key && e.client_updated_at === sent.client_updated_at))
  writeQueue(storage, runId, next)
}

export async function drainQueue(storage, runId, send) {
  const snapshot = readQueue(storage, runId)
  const steps = snapshot.filter(e => e.kind === 'step').sort((a, b) => a.step_no - b.step_no)
  const finish = snapshot.find(e => e.kind === 'finish')
  const failed = []
  let sent = 0

  const trySend = async entry => {
    try {
      const res = await send(entry)
      if (res?.error) { failed.push({ entry, error: res.error }); return false }
      removeIfUnchanged(storage, runId, entry)
      sent += 1
      return true
    } catch (error) {
      failed.push({ entry, error })
      return false
    }
  }

  for (const entry of steps) await trySend(entry)
  // Finish only once every step has reached the server - re-read, since a tick may have
  // been queued while the steps above were in flight.
  const stepsStillQueued = readQueue(storage, runId).some(e => e.kind === 'step')
  if (finish && failed.length === 0 && !stepsStillQueued) await trySend(finish)

  return { sent, failed, remaining: readQueue(storage, runId) }
}

export function mergeServerAndQueue(serverRows, queue) {
  const queued = new Map((queue || []).filter(e => e.kind === 'step').map(e => [e.step_no, e]))
  return (serverRows || []).map(row => {
    const q = queued.get(row.step_no)
    if (q && isNewer(q.client_updated_at, row.client_updated_at)) {
      return {
        ...row,
        done_at: q.done_at,
        skipped: q.skipped,
        measured_value: q.measured_value,
        note: q.note,
        client_updated_at: q.client_updated_at,
        syncState: 'waiting',
      }
    }
    return { ...row, syncState: 'saved' }
  })
}

// True when a send failed only because there is no signal (fetch never reached the server).
// Such ticks are simply "waiting"; only real server rejections are shown as errors.
const NETWORK_ERROR = /failed to fetch|networkerror|network request failed|load failed|internet.?disconnected|err_network/i
export function isNetworkError(error, online = typeof navigator !== 'undefined' ? navigator.onLine : true) {
  if (online === false) return true
  if (!error) return false
  const text = `${error?.name || ''} ${error?.message || ''} ${error?.details || ''} ${typeof error === 'string' ? error : ''}`
  return NETWORK_ERROR.test(text)
}
