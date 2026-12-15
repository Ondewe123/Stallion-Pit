import { expect, it } from 'vitest'
import { odometerReading } from './odometerReading'

const today = new Date(2026, 11, 15, 9)
const row = (odometer_km, date) => ({ odometer_km, date })

it('returns the date of the latest actual reading, even when an older value was higher', () => {
  expect(odometerReading([row(211000, '2026-10-15'), row(210243, '2026-12-13')], today)).toEqual({
    km: 210243, date: '2026-12-13', dateLabel: '13 Dec 2026', daysAgo: 2,
  })
})

it('ignores blank mileage and uses the larger reading if dates are tied', () => {
  expect(odometerReading([row('900', '2026-12-14'), row('880', '2026-12-14'), row(null, '2026-12-15')], today))
    .toMatchObject({ km: 900, daysAgo: 1 })
})

it('reads scan timestamps in the local calendar and handles same-day readings', () => {
  const time = new Date(2026, 11, 15, 0, 30)
  expect(odometerReading([row(1000, time.toISOString())], today)).toMatchObject({ date: '2026-12-15', daysAgo: 0 })
})

it('never gives an age to dates or mileage that cannot be verified', () => {
  expect(odometerReading([row(5, ''), row(5, '2026-02-30'), row(-1, '2026-12-15')], today)).toBeNull()
})

it('keeps calendar-day differences across short or long days and does not pretend future readings are current', () => {
  expect(odometerReading([row(8, '2026-10-15')], today).daysAgo).toBe(61)
  expect(odometerReading([row(8, '2026-12-16')], today).daysAgo).toBe(-1)
})
