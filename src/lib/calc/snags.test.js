import { describe, it, expect } from 'vitest'
import { sortSnagsBySeverity } from './snags'

describe('sortSnagsBySeverity', () => {
  it('puts Critical and High before Medium and Low, oldest first within a level', () => {
    const input = [
      { title: 'paint', severity: 'Low', reported_at: '2021-06-18' },
      { title: 'tank', severity: 'Medium', reported_at: '2026-01-18' },
      { title: 'brake', severity: 'High', reported_at: '2025-06-18' },
      { title: 'ac', severity: 'Medium', reported_at: '2020-06-18' },
      { title: 'fire', severity: 'Critical', reported_at: '2026-12-01' },
    ]
    expect(sortSnagsBySeverity(input).map(s => s.title)).toEqual(['fire', 'brake', 'ac', 'tank', 'paint'])
  })

  it('puts unknown severity last and does not mutate the input', () => {
    const input = [{ title: 'x', severity: null }, { title: 'y', severity: 'Low' }]
    expect(sortSnagsBySeverity(input).map(s => s.title)).toEqual(['y', 'x'])
    expect(input[0].title).toBe('x')
  })

  it('handles empty input', () => {
    expect(sortSnagsBySeverity(undefined)).toEqual([])
  })
})
