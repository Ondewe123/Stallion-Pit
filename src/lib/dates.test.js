import { describe, it, expect } from 'vitest'
import { localToday, toLocalDateStr, localMonthsAgo } from './dates'

describe('toLocalDateStr', () => {
  it('uses the local calendar day, not the UTC one', () => {
    // 01:30 local on 18 Oct — in Nairobi (UTC+3) toISOString() would say 17 Oct
    expect(toLocalDateStr(new Date(2026, 9, 18, 1, 30))).toBe('2026-10-18')
    expect(toLocalDateStr(new Date(2026, 9, 18, 23, 59))).toBe('2026-10-18')
  })
  it('zero-pads month and day', () => {
    expect(toLocalDateStr(new Date(2026, 0, 5))).toBe('2026-01-05')
  })
})

describe('localToday', () => {
  it('is computed at call time (not frozen at module load)', () => {
    expect(localToday()).toBe(toLocalDateStr(new Date()))
  })
})

describe('localMonthsAgo', () => {
  it('steps back whole months from the given date', () => {
    expect(localMonthsAgo(3, new Date(2026, 9, 18, 1, 0))).toBe('2026-07-18')
    expect(localMonthsAgo(12, new Date(2026, 0, 10))).toBe('2025-01-10')
  })
})
