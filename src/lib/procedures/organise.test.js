import { describe, expect, it } from 'vitest'
import { chapterLabel, chapterOf, groupByChapter, loadPins, matchesQuery, pinnedOnTop, savePins, OWN_KEY } from './organise'

const haynes = [{ ref: 'HAYNES', kind: 'haynes' }]

describe('chapterOf', () => {
  it('reads Renault MR 307 section numbers', () => {
    expect(chapterOf({ title: 'MR307 3.12 Front brake pads' })).toEqual({ manual: 'MR 307', chapter: '3', section: '3.12', rest: 'Front brake pads' })
  })
  it('reads ElsaWin repair groups and names them', () => {
    const elsa = [{ ref: 'ELSA-40', kind: 'other' }]
    expect(chapterOf({ title: '40.25 Removing drive shaft', sources: elsa })).toMatchObject({ manual: 'ElsaWin', chapter: '40', section: '40.25' })
    expect(chapterLabel('ElsaWin', '40')).toBe('40 Front suspension and drive shafts')
    expect(chapterLabel('ElsaWin', '00')).toBe('00 Technical data')
    expect(chapterLabel('ElsaWin', '99')).toBe('Chapter 99')
  })
  it('reads Haynes section numbers including lettered chapters', () => {
    expect(chapterOf({ title: '4A.07 Fuel tank - removal', sources: haynes })).toMatchObject({ manual: 'Haynes', chapter: '4A', section: '4A.07' })
  })
  it('treats titles without a section as job plans', () => {
    expect(chapterOf({ title: 'Rear right brake noise: diagnose' })).toMatchObject({ manual: null, section: null })
  })
})

describe('groupByChapter', () => {
  const list = [
    { id: 'a', title: '10.02 Front hub bearing', sources: haynes },
    { id: 'b', title: '9.10 Master cylinder', sources: haynes },
    { id: 'c', title: '9.02 Hydraulic system - bleeding', sources: haynes },
    { id: 'd', title: 'Rear right brake noise' },
    { id: 'e', title: '4A.01 General information', sources: haynes },
  ]
  it('puts job plans first, then chapters in natural order, sections in number order', () => {
    const groups = groupByChapter(list)
    expect(groups.map(g => g.key)).toEqual([OWN_KEY, 'Haynes|4A', 'Haynes|9', 'Haynes|10'])
    expect(groups[2].label).toBe('9 Braking system')
    expect(groups[2].items.map(p => p.id)).toEqual(['c', 'b'])
    expect(groups[2].items[0].shortTitle).toBe('Hydraulic system - bleeding')
  })
  it('sorts section 1.10 after 1.9', () => {
    const groups = groupByChapter([{ id: 'x', title: 'MR307 1.10 B' }, { id: 'y', title: 'MR307 1.9 A' }])
    expect(groups[0].items.map(p => p.id)).toEqual(['y', 'x'])
  })
  it('handles an empty list', () => {
    expect(groupByChapter(undefined)).toEqual([])
  })
})

describe('matchesQuery', () => {
  const p = { title: 'MR307 3.12 Front brake pads', system: 'Brakes' }
  it('matches every word anywhere in title or system, ignoring case', () => {
    expect(matchesQuery(p, 'PADS front')).toBe(true)
    expect(matchesQuery(p, '3.12')).toBe(true)
    expect(matchesQuery(p, 'rear pads')).toBe(false)
    expect(matchesQuery(p, '  ')).toBe(true)
  })
})

describe('pinnedOnTop', () => {
  it('lists open-run procedures first, then pinned ones, without duplicates', () => {
    const list = [
      { id: '1', title: 'B', openRunCount: 0 },
      { id: '2', title: 'A', openRunCount: 1 },
      { id: '3', title: 'C', openRunCount: 0 },
    ]
    expect(pinnedOnTop(list, ['3', '2']).map(p => p.id)).toEqual(['2', '3'])
  })
})

describe('pins storage', () => {
  it('round-trips per vehicle and survives bad data', () => {
    const store = new Map()
    const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
    savePins('v1', ['a', 'b'], storage)
    expect(loadPins('v1', storage)).toEqual(['a', 'b'])
    expect(loadPins('v2', storage)).toEqual([])
    store.set('sp.procedurePins.v3', '{bad')
    expect(loadPins('v3', storage)).toEqual([])
  })
})
