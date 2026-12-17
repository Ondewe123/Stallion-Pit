import { describe, it, expect } from 'vitest'
import { exifTimeToIso, choosePhotoTime, cleanPosition, paymentChoices } from './fuelPhotoMeta'

describe('exifTimeToIso', () => {
  it('reads phone local time as Nairobi time when no offset is stored', () => {
    expect(exifTimeToIso('2026:12:08 16:12:05')).toBe('2026-12-08T13:12:05.000Z')
  })
  it('uses the stored offset when present', () => {
    expect(exifTimeToIso('2026:12:08 16:12:05', '+00:00')).toBe('2026-12-08T16:12:05.000Z')
  })
  it('rejects junk', () => {
    expect(exifTimeToIso('0000:00:00 00:00:00')).toBeNull()
    expect(exifTimeToIso(null)).toBeNull()
  })
})

describe('choosePhotoTime', () => {
  it('prefers EXIF', () => {
    expect(choosePhotoTime({ exifIso: '2026-12-08T13:12:05.000Z', fileModifiedMs: 1, nowMs: 2 }).time_source).toBe('exif')
  })
  it('treats a just-made file as a camera shot', () => {
    const now = Date.parse('2026-12-17T10:00:00Z')
    expect(choosePhotoTime({ exifIso: null, fileModifiedMs: now - 5000, nowMs: now }).time_source).toBe('camera')
  })
  it('falls back to the file time', () => {
    const now = Date.parse('2026-12-17T10:00:00Z')
    const r = choosePhotoTime({ exifIso: null, fileModifiedMs: Date.parse('2026-12-08T13:12:05Z'), nowMs: now })
    expect(r).toEqual({ taken_at: '2026-12-08T13:12:05.000Z', time_source: 'file' })
  })
})

describe('cleanPosition', () => {
  it('keeps real coordinates and drops zeros', () => {
    expect(cleanPosition(-1.2345678, 36.8123456)).toEqual({ latitude: -1.234568, longitude: 36.812346 })
    expect(cleanPosition(0, 0)).toEqual({ latitude: null, longitude: null })
    expect(cleanPosition(undefined, 36)).toEqual({ latitude: null, longitude: null })
  })
})

describe('paymentChoices', () => {
  const photo = { vehicle_id: 'm', taken_at: '2026-12-08T13:12:00Z' }
  const rows = [
    { transaction_id: 'far', vehicle_id: 'm', occurred_at: '2026-12-10T12:53:00Z' },
    { transaction_id: 'near', vehicle_id: 'm', occurred_at: '2026-12-08T13:20:00Z' },
    { transaction_id: 'other-car', vehicle_id: 'p', occurred_at: '2026-12-08T13:12:00Z' },
    { transaction_id: 'mid', vehicle_id: 'm', occurred_at: '2026-12-08T09:00:00Z' },
  ]
  it('offers same-car payments within a day, nearest first', () => {
    expect(paymentChoices(photo, rows).map(r => r.transaction_id)).toEqual(['near', 'mid'])
  })
})
