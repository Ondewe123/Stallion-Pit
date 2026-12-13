import { describe, it, expect } from 'vitest'
import { indexLibrary, lookupCode, normCode, sourceLabel } from './dtcLibrary'

const LIB = [
  { code: 'P1639', alt_code: '18047', system: '01 Engine', meaning: 'Pedal senders implausible', source: 'VW' },
  { code: '01044', alt_code: null, system: '03 Brakes / ABS', meaning: 'ABS incorrectly coded', source: 'VW' },
  { code: '01044', alt_code: null, system: '15 Airbag', meaning: 'Airbag incorrectly coded', source: 'VW' },
  { code: '00532', alt_code: null, system: '15 Airbag', meaning: 'Supply voltage', source: 'VW', source_model: 'Polo 6N' },
]

describe('dtcLibrary', () => {
  const idx = indexLibrary(LIB)
  it('normalises codes', () => { expect(normCode(' p1639 ')).toBe('P1639') })
  it('matches P-code and its VAG number', () => {
    expect(lookupCode(idx, 'P1639', '01 Engine').entries[0].meaning).toMatch(/Pedal/)
    expect(lookupCode(idx, '18047', '').entries).toHaveLength(1)
  })
  it('prefers the code\'s own module', () => {
    const r = lookupCode(idx, '01044', '15 Airbag')
    expect(r.sameModule).toBe(true)
    expect(r.entries.map(e => e.meaning)).toEqual(['Airbag incorrectly coded'])
  })
  it('falls back to other modules and says so', () => {
    const r = lookupCode(idx, '00532', '09 Central electrics')
    expect(r.sameModule).toBe(false)
    expect(r.entries).toHaveLength(1)
  })
  it('returns null when unknown', () => { expect(lookupCode(idx, '99999', '')).toBeNull() })
  it('labels the source', () => { expect(sourceLabel(LIB[3])).toBe('VW · Polo 6N') })
})
