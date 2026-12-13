import { describe, expect, it } from 'vitest'
import { groupCodesByModule } from '../lib/dtcScans.js'

describe('groupCodesByModule', () => {
  it('groups by module in address order and keeps report order inside', () => {
    const g = groupCodesByModule([
      { id: 1, module: '46 Comfort', code: '01333' },
      { id: 2, module: '01 Engine', code: 'P1639' },
      { id: 3, module: '01 Engine', code: 'P1564' },
      { id: 4, module: '09 Central electrics', code: '01598' },
      { id: 5, code: 'X' },
    ])
    expect(g.map(x => x.module)).toEqual(['01 Engine', '09 Central electrics', '46 Comfort', 'Other'])
    expect(g[0].codes.map(c => c.code)).toEqual(['P1639', 'P1564'])
  })
})
