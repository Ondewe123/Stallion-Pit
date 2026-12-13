import { describe, expect, it } from 'vitest'
import { isDuplicateCaution, jobDrawing, wisBlocks, wisCaption } from './wisText'

describe('wisBlocks', () => {
  it('keeps lines and turns " | " rows into a table', () => {
    const t = 'Rear axle brake caliper\nModel 202 | BA42.10 | Self-locking bolt | Nm | 55\nModel 208 | BA42.10 | Hose | Nm | 14\nCheck for leaks'
    expect(wisBlocks(t)).toEqual([
      { type: 'line', text: 'Rear axle brake caliper' },
      { type: 'table', rows: [['Model 202', 'BA42.10', 'Self-locking bolt', 'Nm', '55'], ['Model 208', 'BA42.10', 'Hose', 'Nm', '14']] },
      { type: 'line', text: 'Check for leaks' },
    ])
  })
  it('drops blank lines', () => {
    expect(wisBlocks('a\n\n  \nb')).toEqual([{ type: 'line', text: 'a' }, { type: 'line', text: 'b' }])
  })
})

describe('isDuplicateCaution', () => {
  it('matches a warning that repeats the step text, ignoring spacing', () => {
    expect(isDuplicateCaution('23 t 7.0\n3 003', '23  t  7.0 3 003')).toBe(true)
    expect(isDuplicateCaution('Plug connections immediately', 'Disconnect hose')).toBe(false)
    expect(isDuplicateCaution('', '')).toBe(false)
  })
})

describe('wisCaption', () => {
  it('formats tool numbers and hides drawing codes', () => {
    expect(wisCaption('000589750300')).toBe('Tool 000 589 75 03 00')
    expect(wisCaption('p4210026606')).toBe('WIS drawing')
    expect(wisCaption('p4210026606', { jobDrawing: true })).toMatch(/^Job drawing/)
    expect(wisCaption('Front caliper')).toBe('Front caliper')
  })
})

describe('jobDrawing', () => {
  it('is the picture on step 1 of a WIS page', () => {
    const proc = { external_key: 'mb-c180/wis/AR42.10-P-0080AM', procedure_steps: [{ step_no: 2 }, { step_no: 1, image_path: 'x.png', image_caption: 'p1' }] }
    expect(jobDrawing(proc)).toMatchObject({ path: 'x.png', stepNo: 1 })
    expect(jobDrawing({ ...proc, external_key: 'polo/1' })).toBe(null)
    expect(jobDrawing({ ...proc, procedure_steps: [{ step_no: 1 }, { step_no: 2, image_path: 'y.png' }] })).toBe(null)
  })
})
