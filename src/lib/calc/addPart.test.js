import { describe, it, expect } from 'vitest'
import { ipcDefaultQty, partInput, toJobPartRow, toWantedPartRow } from './addPart'
import { lineCost } from './toBuy'

const ipc = { id: 'ipc1', part_number: 'A0024205120', name: 'BRAKE PAD SET', quantity: '1' }

describe('ipcDefaultQty', () => {
  it('uses a numeric catalogue quantity, else 1', () => {
    expect(ipcDefaultQty({ quantity: '4' })).toBe(4)
    expect(ipcDefaultQty({ quantity: 'NB' })).toBe(1)
    expect(ipcDefaultQty({ quantity: '-' })).toBe(1)
    expect(ipcDefaultQty({})).toBe(1)
  })
})

describe('partInput', () => {
  it('takes name and number from the IPC part', () => {
    expect(partInput({ ipcPart: ipc }, { quantity: 2, unitKes: 3000 })).toEqual({
      name: 'BRAKE PAD SET', partNumber: 'A0024205120', ipcPartId: 'ipc1', brand: 'IPC', qty: 2, unit: 3000, total: 6000,
    })
  })
  it('takes a typed part, trims it, and leaves price blank when not given', () => {
    expect(partInput({ name: '  NGK BCP6E ', partNumber: ' BCP6E ' }, { quantity: '4', unitKes: '' })).toEqual({
      name: 'NGK BCP6E', partNumber: 'BCP6E', ipcPartId: null, brand: null, qty: 4, unit: null, total: null,
    })
  })
  it('refuses a part with no name and falls back to qty 1', () => {
    expect(partInput({ name: '   ' })).toBeNull()
    expect(partInput({ name: 'Bulb' }, { quantity: 0 }).qty).toBe(1)
  })
})

describe('row builders', () => {
  it('builds a planned work order line', () => {
    const row = toJobPartRow(partInput({ ipcPart: ipc }, { quantity: 1 }), 'wo1')
    expect(row).toEqual({
      work_order_id: 'wo1', ipc_part_id: 'ipc1', part_name: 'BRAKE PAD SET', part_number: 'A0024205120', brand: 'IPC',
      status: 'Planned', quantity: 1, unit_cost_kes: null, total_cost_kes: null,
    })
  })
  it('builds a Wanted parts row that never counts as spend but still prices on To buy', () => {
    const row = toWantedPartRow(partInput({ name: 'NGK BCP6E' }, { quantity: 4, unitKes: 700 }), 'merc', '2026-12-05')
    expect(row).toMatchObject({ vehicle_id: 'merc', purchased_at: '2026-12-05', status: 'Wanted', quantity: 4, unit_cost_kes: 700, total_cost_kes: null })
    expect(lineCost(row)).toBe(2800)
  })
})
