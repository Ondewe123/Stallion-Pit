// Progress of a procedure run from its run-step rows — pure.

export function runProgress(rows) {
  const list = rows || []
  const byPhase = []
  const phaseIndex = new Map()
  let done = 0
  let skipped = 0
  for (const r of list) {
    const phase = r.phase_snapshot || ''
    if (!phaseIndex.has(phase)) {
      phaseIndex.set(phase, byPhase.length)
      byPhase.push({ phase, total: 0, done: 0, skipped: 0 })
    }
    const p = byPhase[phaseIndex.get(phase)]
    p.total += 1
    if (r.skipped) { skipped += 1; p.skipped += 1 } else if (r.done_at) { done += 1; p.done += 1 }
  }
  return { total: list.length, done, skipped, remaining: list.length - done - skipped, byPhase }
}
