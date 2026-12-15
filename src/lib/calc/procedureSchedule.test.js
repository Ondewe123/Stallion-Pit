import { describe, expect, it } from 'vitest'
import { scheduleProfile, sourcedItems, isTracked } from './procedureSchedule'

const polo = { make: 'Volkswagen', model: 'Polo', year: 2004, engine_code: 'BBY' }
const mercedes = { make: 'Mercedes-Benz', model: 'C180', year: 1996 }
const poloDoc = { id: 'polo-fluid', job_key: 'elsa-33420387', title: '47.17 Changing brake fluid (every 2 years)' }

describe('procedure-backed maintenance schedules', () => {
  it('only applies interval rules to the two verified model/year/engine combinations', () => {
    expect(scheduleProfile(polo).name).toBe('Volkswagen Polo 9N · BBY')
    expect(scheduleProfile(mercedes).name).toBe('Mercedes C180 · W202')
    expect(scheduleProfile({ ...mercedes, year: 1998 })).toBeNull()
    expect(scheduleProfile({ ...polo, engine_code: 'BTS' })).toBeNull()
    expect(scheduleProfile({ ...polo, year: 2009 })).toBeNull()
  })

  it('requires its expected source, and does not convert a reset instruction or a stale interval', () => {
    expect(sourcedItems(scheduleProfile(polo), [{ id: 'reset', job_key: 'elsa-31356601', title: 'Resetting service interval display' }])).toEqual([])
    expect(sourcedItems(scheduleProfile(polo), [{ ...poloDoc, title: 'Replace brake fluid every three years' }])).toEqual([])
    expect(sourcedItems(scheduleProfile(polo), [poloDoc])).toMatchObject([{ item: 'Brake fluid change', km: null, months: 24, source: poloDoc }])
  })

  it('preserves the separate oil cadence, and ignores archived or different jobs', () => {
    expect(isTracked({ item: 'Inspection service' }, [{ item: 'Engine Oil', is_active: true }])).toBe(false)
    expect(isTracked({ item: 'Brake fluid change' }, [{ item: 'Brake Fluid', is_active: false }])).toBe(false)
    expect(isTracked({ item: 'Brake fluid change' }, [{ item: 'BRAKE-FLUID', is_active: true }])).toBe(true)
    expect(isTracked({ item: 'Brake fluid change' }, [{ item: 'Brake fluid top-up', is_active: true }])).toBe(false)
  })
})
