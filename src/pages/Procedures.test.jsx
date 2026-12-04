// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { groupByJob } from './Procedures.jsx'

describe('groupByJob', () => {
  it('groups Haynes and WIS versions of the same job', () => {
    const groups = groupByJob([
      { id: '1', job_key: 'parking-brake-adjust', title: 'Parking brake — Haynes' },
      { id: '2', job_key: 'starter-overhaul', title: 'Starter — WIS' },
      { id: '3', job_key: 'parking-brake-adjust', title: 'Parking brake — WIS' },
    ])
    expect(groups.map(g => g.job_key)).toEqual(['parking-brake-adjust', 'starter-overhaul'])
    expect(groups[0].items.map(p => p.id)).toEqual(['1', '3'])
  })

  it('handles an empty list', () => {
    expect(groupByJob([])).toEqual([])
    expect(groupByJob(undefined)).toEqual([])
  })
})
