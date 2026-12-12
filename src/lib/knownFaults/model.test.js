import { describe, expect, it } from 'vitest'
import { faultsBySnag, formatSources, groupBySystem, lines, matchesFaultQuery, parsePartNumbers, parseSources, sortFaults } from './model.js'

describe('known faults model', () => {
  it('sorts confirmed and suspected first, then by confidence', () => {
    const out = sortFaults([
      { title: 'b', status: 'Watch', confidence: 'High' },
      { title: 'a', status: 'Suspected', confidence: 'Low' },
      { title: 'c', status: 'Watch', confidence: 'Medium' },
    ])
    expect(out.map(f => f.title)).toEqual(['a', 'b', 'c'])
  })

  it('groups by system in the fixed order, blanks under Other', () => {
    const g = groupBySystem([{ title: 'x', system: 'Electrics' }, { title: 'y', system: 'Engine' }, { title: 'z' }])
    expect(g.map(s => s.system)).toEqual(['Engine', 'Electrics', 'Other'])
  })

  it('strips list markers from lines', () => {
    expect(lines('1. top mount\n2) drop link\n- bush\n\n')).toEqual(['top mount', 'drop link', 'bush'])
  })

  it('parses part numbers and sources', () => {
    expect(parsePartNumbers('6Q0 945 511, 1J0 949 117\nG 052 162')).toEqual(['6Q0 945 511', '1J0 949 117', 'G 052 162'])
    const s = parseSources('uk-polos t=60321 | https://a.example/x\nhttps://b.example')
    expect(s).toEqual([{ label: 'uk-polos t=60321', url: 'https://a.example/x' }, { label: 'https://b.example', url: 'https://b.example' }])
    expect(formatSources(s)).toBe('uk-polos t=60321 | https://a.example/x\nhttps://b.example')
  })

  it('searches part numbers and text', () => {
    expect(matchesFaultQuery({ title: 'EPC', part_numbers: ['6Q0 945 511'] }, '945')).toBe(true)
    expect(matchesFaultQuery({ title: 'EPC' }, 'strut')).toBe(false)
  })

  it('indexes faults by snag', () => {
    expect(faultsBySnag([{ id: 1, snag_id: 's1' }, { id: 2 }])).toEqual({ s1: [{ id: 1, snag_id: 's1' }] })
  })
})
