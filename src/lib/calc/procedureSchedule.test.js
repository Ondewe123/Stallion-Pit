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

it('turns services into distinct component jobs rather than tracking whole worksheets', () => {
  const profile = scheduleProfile(mercedes)
  const inspection = { id: 'a', job_key: 'wis-ap0020p0013a', title: '00.20 Inspection service every 15000 km/annually' }
  const major = { id: 'b', job_key: 'wis-ap0020p0014a', title: '00.20 Maintenance service every 30 000 km/2 years' }
  const rows = sourcedItems(profile, [inspection, major])
  expect(rows).toContainEqual(expect.objectContaining({ item: 'Spark plugs — replace', km: 30000, months: 24, source: major, category: 'Engine' }))
  expect(rows).toContainEqual(expect.objectContaining({ item: 'Coolant — replace', km: null, months: 36, source: major, category: 'Cooling' }))
  expect(rows.filter(r => r.item === 'Tyre condition and tread — inspect')).toHaveLength(1)
  expect(rows.some(r => /fuel filter|automatic transmission|inspection service|maintenance service/i.test(r.item))).toBe(false)
})

it('recognizes already tracked replace jobs without hiding a distinct inspection', () => {
  const items = [{ item: 'Spark Plugs' }, { item: 'Engine Oil' }, { item: 'Oil Filter' }]
  expect(isTracked({ item: 'Spark plugs — replace' }, items)).toBe(true)
  expect(isTracked({ item: 'Engine oil and filter — replace' }, items)).toBe(true)
  expect(isTracked({ item: 'Engine oil and filter — replace' }, items.slice(0, 2))).toBe(false)
  expect(isTracked({ item: 'Spark plugs — inspect' }, items)).toBe(false)
})

it('uses the verified C180 PMS and recorded 580 equipment without assuming oxygen sensor replacement', () => {
  const actual = { ...mercedes, vin: 'ADB20201800000000', option_codes: ['305', '580'] }
  const profile = scheduleProfile(actual)
  const major = { id: 'b', job_key: 'wis-ap0020p0014a', title: '00.20 Maintenance service every 30 000 km/2 years' }
  const rows = sourcedItems(profile, [major])
  expect(scheduleProfile({ ...actual, option_codes: ['580', '305'] })).toBe(profile)
  expect(rows).toContainEqual(expect.objectContaining({ item: 'Fuel filter — replace', km: 90000, months: 48 }))
  expect(rows).toContainEqual(expect.objectContaining({ item: 'Air-conditioning refrigerant level — check', km: 30000, months: 24 }))
  expect(rows).toContainEqual(expect.objectContaining({ item: 'Cabin dust filter — replace', km: 30000, months: 24 }))
  expect(rows.some(r => /lambda|oxygen/.test(r.item))).toBe(false)
  expect(profile.conditional.find(r => /lambda/.test(r.item)).condition).toMatch(/PMS.*catalyst/i)
  expect(isTracked({item: 'Fuel filter — replace'}, [{item: 'Fuel Filter'}])).toBe(true)
  expect(isTracked({item: 'Fuel filter — replace'}, [{item: 'Fuel Filter Inspection'}])).toBe(false)
  expect(sourcedItems(scheduleProfile({ ...actual, engine_code: 'M111.921', option_codes: ['581'] }), [major]).some(r => /fuel filter|refrigerant/.test(r.item))).toBe(false)
})
