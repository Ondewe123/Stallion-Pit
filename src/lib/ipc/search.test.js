import { describe, it, expect } from 'vitest'
import { matchesPart, filterParts, groupOptions, sortIpcParts } from './search'

const parts = [
  { id: 'p1', diagram_id: 'd1', branch: 'body', catalog_group: '24', part_number: 'A2022401617', replacement_numbers: '', name: 'ENGINE MOUNTING FRONT LEFT', usage: '', remarks: '' },
  { id: 'p2', diagram_id: 'd2', branch: 'body', catalog_group: '26', part_number: 'A2022600109', replacement_numbers: 'A2022600209', name: 'SHIFT LEVER', usage: 'AUTOMATIC', remarks: 'M 6X20' },
]

describe('matchesPart', () => {
  it('matches part number, replacement number, name, usage, and remarks', () => {
    expect(matchesPart(parts[0], 'A2022401617')).toBe(true)
    expect(matchesPart(parts[1], 'A2022600209')).toBe(true)
    expect(matchesPart(parts[1], 'shift')).toBe(true)
    expect(matchesPart(parts[1], 'automatic')).toBe(true)
    expect(matchesPart(parts[1], 'm 6x20')).toBe(true)
  })
})

describe('filterParts', () => {
  it('filters by query, diagram, group, and branch', () => {
    expect(filterParts(parts, { query: 'engine' }).map(p => p.id)).toEqual(['p1'])
    expect(filterParts(parts, { diagramId: 'd2' }).map(p => p.id)).toEqual(['p2'])
    expect(filterParts(parts, { group: '24' }).map(p => p.id)).toEqual(['p1'])
    expect(filterParts(parts, { branch: 'body' }).map(p => p.id)).toEqual(['p1', 'p2'])
  })
})

describe('groupOptions', () => {
  it('counts diagrams per group', () => {
    expect(groupOptions([
      { catalog_group: '24', group_name: '24' },
      { catalog_group: '24', group_name: '24' },
      { catalog_group: '26', group_name: '26' },
    ])).toEqual([
      { value: '24', label: '24 - Engine suspension', count: 2 },
      { value: '26', label: '26 - Transmission shift controls', count: 1 },
    ])
  })

  it('uses real source group names before fallback names', () => {
    expect(groupOptions([
      { catalog_group: '10', group_name: 'Fuel supply' },
    ])).toEqual([
      { value: '10', label: '10 - Fuel supply', count: 1 },
    ])
  })
})

describe('sortIpcParts', () => {
  it('orders by diagram, then item number as a number, then part number', () => {
    const rows = [
      { id: 'a', catalog_group: '91', subgroup: '225', item_no: '38', part_number: 'A2088600369' },
      { id: 'b', catalog_group: '91', subgroup: '225', item_no: '10', part_number: 'A2028600000' },
      { id: 'c', catalog_group: '91', subgroup: '225', item_no: '38', part_number: 'A2028607069' },
      { id: 'd', catalog_group: '91', subgroup: '225', item_no: '2', part_number: 'A2029999999' },
      { id: 'e', catalog_group: '91', subgroup: '225', item_no: '-----', part_number: 'A0000000001' },
      { id: 'f', catalog_group: '42', subgroup: '045', item_no: '44', part_number: 'A1111111111' },
      { id: 'g', catalog_group: '91', subgroup: '225', item_no: '38', part_number: 'A2028607569' },
    ]
    expect(sortIpcParts(rows).map(r => r.id)).toEqual(['f', 'd', 'b', 'c', 'g', 'a', 'e'])
  })

  it('does not change the input array', () => {
    const rows = [{ item_no: '10' }, { item_no: '2' }]
    sortIpcParts(rows)
    expect(rows[0].item_no).toBe('10')
  })
})
