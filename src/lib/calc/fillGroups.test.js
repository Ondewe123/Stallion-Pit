import { describe, it, expect } from 'vitest'
import { groupFillsByMonth } from './fillGroups'

describe('groupFillsByMonth', () => {
  it('groups by month in incoming order with totals', () => {
    const g = groupFillsByMonth([
      { id: 1, logged_at: '2026-12-02', total_cost_kes: 2000, volume_litres: 10.5 },
      { id: 2, logged_at: '2026-11-28', total_cost_kes: 3000, volume_litres: 15 },
      { id: 3, logged_at: '2026-11-03', total_cost_kes: 1000, volume_litres: 5 },
    ])
    expect(g.map(x => x.label)).toEqual(['DEC 2026', 'NOV 2026'])
    expect(g[1].logs.map(l => l.id)).toEqual([2, 3])
    expect(g[1].cost).toBe(4000)
    expect(g[1].litres).toBe(20)
  })
  it('handles empty and undated fills', () => {
    expect(groupFillsByMonth([])).toEqual([])
    expect(groupFillsByMonth([{ id: 1 }])[0].label).toBe('No date')
  })
})

import { groupFillsByYear } from './fillGroups'

describe('groupFillsByYear', () => {
  it('nests months under years with totals', () => {
    const y = groupFillsByYear([
      { logged_at: '2026-01-02', total_cost_kes: 100, volume_litres: 1 },
      { logged_at: '2025-12-30', total_cost_kes: 200, volume_litres: 2 },
      { logged_at: '2025-11-01', total_cost_kes: 300, volume_litres: 3 },
    ])
    expect(y.map(x => x.key)).toEqual(['2026', '2025'])
    expect(y[1].months.map(m => m.label)).toEqual(['DEC 2025', 'NOV 2025'])
    expect(y[1].count).toBe(2)
    expect(y[1].cost).toBe(500)
  })
})
