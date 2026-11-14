import { describe, expect, it } from 'vitest'
import { FORMAT, validateProcedureFile } from './format.js'
import { sampleFile } from './testFixtures.js'

describe('validateProcedureFile', () => {
  it('exports the format name', () => {
    expect(FORMAT).toBe('procedure.v1')
  })

  it('accepts the sample file', () => {
    expect(validateProcedureFile(sampleFile())).toEqual([])
  })

  it('rejects wrong format', () => {
    const errors = validateProcedureFile(sampleFile({ format: 'procedure.v0' }))
    expect(errors.some(e => e.includes('format'))).toBe(true)
  })

  it('reports missing title and unknown source_ref together', () => {
    const file = sampleFile({ title: '' })
    file.steps[1].source_ref = 'H8'
    const errors = validateProcedureFile(file)
    expect(errors.length).toBeGreaterThanOrEqual(2)
    expect(errors.some(e => e.toLowerCase().includes('title'))).toBe(true)
    expect(errors).toContain("Step 2: source_ref 'H8' is not listed in sources")
  })

  it('rejects non-numeric torque on step 3', () => {
    const file = sampleFile()
    file.steps[2].torque_nm = '110 Nm'
    const errors = validateProcedureFile(file)
    expect(errors.some(e => e.startsWith('Step 3') && e.includes('torque_nm'))).toBe(true)
  })

  it('rejects empty steps', () => {
    expect(validateProcedureFile(sampleFile({ steps: [] })).some(e => e.includes('steps'))).toBe(true)
  })

  it('rejects duplicate source refs', () => {
    const file = sampleFile({ sources: [
      { ref: 'H9', kind: 'haynes', citation: 'a' },
      { ref: 'H9', kind: 'wis', citation: 'b' },
    ] })
    expect(validateProcedureFile(file).some(e => e.includes("'H9'") && e.includes('more than once'))).toBe(true)
  })

  it('rejects an unknown source kind and an unknown spec source_ref', () => {
    const file = sampleFile({
      sources: [{ ref: 'H9', kind: 'forum', citation: 'x' }],
      specs: [{ label: 'x', value: '1', source_ref: 'Z' }],
    })
    const errors = validateProcedureFile(file)
    expect(errors.some(e => e.includes('kind'))).toBe(true)
    expect(errors.some(e => e.startsWith('Spec 1'))).toBe(true)
  })

  it('rejects a non-positive part quantity and a non-boolean verify', () => {
    const file = sampleFile()
    file.parts[0].quantity = 0
    file.steps[0].verify = 'yes'
    const errors = validateProcedureFile(file)
    expect(errors.some(e => e.startsWith('Part 1'))).toBe(true)
    expect(errors.some(e => e.startsWith('Step 1') && e.includes('verify'))).toBe(true)
  })

  it.each([null, [], 'text', 42])('rejects %p with one message', input => {
    expect(validateProcedureFile(input)).toHaveLength(1)
  })
})
