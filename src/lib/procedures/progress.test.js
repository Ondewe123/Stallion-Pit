import { describe, expect, it } from 'vitest'
import { runProgress } from './progress.js'

describe('runProgress', () => {
  it('counts done, skipped, remaining', () => {
    const p = runProgress([
      { step_no: 1, phase_snapshot: 'Check', done_at: 't', skipped: false },
      { step_no: 2, phase_snapshot: 'Check', done_at: 't', skipped: true },
      { step_no: 3, phase_snapshot: 'Adjust', done_at: null, skipped: false },
    ])
    expect(p).toMatchObject({ total: 3, done: 1, skipped: 1, remaining: 1 })
  })

  it('groups by phase in order', () => {
    const p = runProgress([
      { step_no: 1, phase_snapshot: 'Check', done_at: 't', skipped: false },
      { step_no: 2, phase_snapshot: 'Adjust', done_at: null, skipped: false },
      { step_no: 3, phase_snapshot: 'Check', done_at: null, skipped: false },
    ])
    expect(p.byPhase).toEqual([
      { phase: 'Check', total: 2, done: 1, skipped: 0 },
      { phase: 'Adjust', total: 1, done: 0, skipped: 0 },
    ])
  })

  it('empty run is all zeros', () => {
    expect(runProgress([])).toEqual({ total: 0, done: 0, skipped: 0, remaining: 0, byPhase: [] })
    expect(runProgress(undefined)).toEqual({ total: 0, done: 0, skipped: 0, remaining: 0, byPhase: [] })
  })
})
