import { describe, it, expect } from 'vitest'
import { economyFigures, economyZone } from './economyBands'

describe('economyFigures', () => {
  it('matches the C180 by make and model', () => {
    expect(economyFigures({ make: 'Mercedes-Benz', model: 'C180' })).toMatchObject({ combined: 8.5, city: 10.6 })
  })
  it('needs the engine code for the Polo', () => {
    expect(economyFigures({ make: 'Volkswagen', model: 'Polo', engine_code: 'BBY' })).toMatchObject({ combined: 7.4 })
    expect(economyFigures({ make: 'Volkswagen', model: 'Polo', engine_code: 'XYZ' })).toBeNull()
  })
  it('returns null for unknown cars', () => {
    expect(economyFigures({ make: 'TestMake', model: 'TestModel' })).toBeNull()
    expect(economyFigures(null)).toBeNull()
  })
})

describe('economyZone', () => {
  const f = { combined: 8.5, city: 10.6 }
  it('bands a reading', () => {
    expect(economyZone(8.35, f)).toBe('green')
    expect(economyZone(8.5, f)).toBe('green')
    expect(economyZone(9.9, f)).toBe('amber')
    expect(economyZone(11, f)).toBe('red')
  })
  it('has no red band without a city figure', () => {
    expect(economyZone(14, { combined: 8.5, city: null })).toBe('amber')
  })
  it('returns null without a reading or figures', () => {
    expect(economyZone(null, f)).toBeNull()
    expect(economyZone(8, null)).toBeNull()
  })
})
