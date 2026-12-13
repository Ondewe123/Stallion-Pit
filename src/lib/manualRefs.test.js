import { describe, expect, it } from 'vitest'
import {
  buildRefIndex, decodeFocus, encodeFocus, findRefs, focusStepNumbers, missingRefs, parseNumList,
  parseProcedureViewKey, procedureChapter, procedureViewKey, segmentText, sectionKey,
} from './manualRefs'

const procs = [
  { id: 'p4a05', title: '4A.05 Fuel gauge sender units - removal and refitting', sources: [{ ref: 'HAYNES', kind: 'haynes' }] },
  { id: 'p4a07', title: '4A.07 Fuel tank and expansion tank - removal and refitting', sources: [{ ref: 'HAYNES', kind: 'haynes' }] },
  { id: 'p1118', title: '11.18 Bumpers - removal and refitting', sources: [{ ref: 'HAYNES', kind: 'haynes' }] },
  { id: 'p9710', title: '97.10 Compact connector at bulkhead', sources: [{ ref: 'ELSA-1' }] },
  { id: 'p9725', title: '97.25 Repairs to wiring harnesses', sources: [{ ref: 'ELSA-1' }] },
  { id: 'p9727', title: '97.27 Repairs to contact housings', sources: [{ ref: 'ELSA-1' }] },
  { id: 'p0001', title: '00.01 Engine number', sources: [{ ref: 'ELSA-1' }] },
  { id: 'pl307', title: 'MR307 3.07 Bleeding', sources: [] },
  { id: 'plan', title: 'Plan A: Fuel filler and vent hose inspection', sources: [] },
]
const index = buildRefIndex(procs, [{ id: 'd1', catalog_group: '47', subgroup: '060', diagram_title: 'FUEL TANK' }])
const links = segs => segs.filter(s => typeof s === 'object' && s.link).map(s => ({ text: s.text, ...s.link }))
const missing = segs => segs.filter(s => typeof s === 'object' && s.missing).map(s => s.text)

describe('parseNumList', () => {
  it('reads ranges, lists and "to"', () => {
    expect(parseNumList('26-31')).toEqual([26, 27, 28, 29, 30, 31])
    expect(parseNumList('6, 26')).toEqual([6, 26])
    expect(parseNumList('2 to 4')).toEqual([2, 3, 4])
    expect(parseNumList('4, 7')).toEqual([4, 7])
  })
})

describe('sectionKey', () => {
  it('normalises padding', () => {
    expect(sectionKey('4A', '07')).toBe('4A.7')
    expect(sectionKey('00', '01')).toBe('0.1')
    expect(sectionKey('4a', 7)).toBe('4A.7')
  })
})

describe('findRefs and segmentText', () => {
  it('links a Haynes section with a step range', () => {
    const l = links(segmentText('following Haynes 4A.07 steps 26-31 for the filler neck', index))
    expect(l).toEqual([expect.objectContaining({ text: '4A.07 steps 26-31', id: 'p4a07', focus: { kind: 'step', list: [26, 27, 28, 29, 30, 31] } })])
  })
  it('links "Chapter 11, Section 18" and "ch.11 section 18"', () => {
    expect(links(segmentText('Remove the liner (Chapter 11, Section 18).', index))[0].id).toBe('p1118')
    expect(links(segmentText('liner (Haynes ch.11 section 18). Keep', index))[0].text).toBe('ch.11 section 18')
  })
  it('links bare VW numbers in brackets and after "procedure"', () => {
    const l = links(segmentText('Crimp and shrink (97.25, 97.27). Pictures: procedure 97.10.', index))
    expect(l.map(x => x.id)).toEqual(['p9725', 'p9727', 'p9710'])
  })
  it('leaves measurements and dates alone', () => {
    expect(links(segmentText('Engine-side wires are 0.35 mm2; pressure 1.06 bar; 00.01 mm', index))).toEqual([])
    expect(links(segmentText('vehicles up to 00.01 only', index))).toEqual([])
  })
  it('links Laguna MR307 sections', () => {
    expect(links(segmentText('bleed in the correct order (3.07).', index))[0].id).toBe('pl307')
  })
  it('uses the context chapter for "section 7 paras 8-15"', () => {
    const l = links(segmentText('tank may need lowering, section 7 paras 8-15', index, { chapter: '4A' }))
    expect(l[0]).toMatchObject({ id: 'p4a07', focus: { kind: 'para', list: [8, 9, 10, 11, 12, 13, 14, 15] } })
    expect(links(segmentText('section 7 paras 8-15', index))).toEqual([])
  })
  it('reads the Haynes page form in source lines', () => {
    const l = links(segmentText('4A-5 section 5 paras 2-3', index))
    expect(l[0]).toMatchObject({ id: 'p4a05', focus: { kind: 'para', list: [2, 3] } })
    expect(links(segmentText('4A-6/7 section 7 paras 22-24', index))[0].id).toBe('p4a07')
  })
  it('does not link a source line to its own procedure', () => {
    expect(links(segmentText('4A•6 §7 para 1', index, { procedureId: 'p4a07', isSource: true }))).toEqual([])
  })
  it('links own-step references to the same procedure', () => {
    const l = links(segmentText('Repeat the brim test (steps 10-12).', index, { procedureId: 'plan' }))
    expect(l[0]).toMatchObject({ id: 'plan', self: true, focus: { kind: 'step', list: [10, 11, 12] } })
  })
  it('links parts diagrams with the item numbers in the text', () => {
    const l = links(segmentText('Vent hoses from 47/060: valve hose (item 38), hose (item 83), items 5, 11', index))
    expect(l[0]).toMatchObject({ to: 'ipc', group: '47', sub: '060', items: [38, 83, 5, 11] })
  })
  it('flags strong references that match nothing, but not loose numbers', () => {
    const segs = segmentText('The ECU runs it (Chapter 4C, Section 2). See IPC 47/999. Rated 12.50 here.', index)
    expect(missing(segs)).toEqual(['Chapter 4C, Section 2', 'IPC 47/999'])
  })
  it('returns plain text without an index', () => {
    expect(segmentText('see 97.25', null)).toEqual(['see 97.25'])
  })
  it('keeps text intact around links', () => {
    const segs = segmentText('a (97.25) b', index)
    expect(segs.map(s => (typeof s === 'string' ? s : s.text)).join('')).toBe('a (97.25) b')
  })
  it('finds no references in plain text', () => {
    expect(findRefs('Chock the front wheels and loosen the bolts.')).toEqual([])
  })
})

describe('focus helpers', () => {
  it('round-trips focus through the view key', () => {
    const key = procedureViewKey('abc', { kind: 'step', list: [26, 27, 28, 6] })
    expect(key).toBe('p:abc|s:6,26-28')
    expect(parseProcedureViewKey(key)).toEqual({ id: 'abc', focus: { kind: 'step', list: [6, 26, 27, 28] } })
    expect(parseProcedureViewKey('p:abc')).toEqual({ id: 'abc', focus: null })
    expect(encodeFocus({ kind: 'para', list: [2, 3] })).toBe('p:2-3')
    expect(decodeFocus('x')).toBeNull()
  })
  it('maps Haynes paras to app steps through source lines', () => {
    const steps = [
      { step_no: 1, source_detail: '4A•6 §7 warnings' },
      { step_no: 23, source_detail: '4A•6 §7 para 22' },
      { step_no: 24, source_detail: '4A•6 §7 para 23' },
    ]
    expect(focusStepNumbers({ kind: 'para', list: [22] }, steps)).toEqual([23])
    expect(focusStepNumbers({ kind: 'step', list: [23, 99] }, steps)).toEqual([23])
  })
  it('works out a plan chapter from its step sources', () => {
    const steps = [{ source_ref: 'HAYNES', source_detail: '4A-6, section 7 para 2' }, { source_ref: 'GEN' }, { source_detail: '4A-5 section 5 paras 2-3' }]
    expect(procedureChapter({ title: 'Plan B: tank leak' }, steps)).toBe('4A')
    expect(procedureChapter({ title: '9.04 Front pads', sources: [{ kind: 'haynes' }] }, [])).toBe('9')
  })
  it('lists the references that matched nothing', () => {
    expect(missingRefs(['ok (97.25)', 'bad (97.99)', 'bad again (97.99)'], index)).toEqual(['97.99'])
  })
})

describe('real-data edge cases', () => {
  it('reads Haynes page ranges and section.para forms', () => {
    const l = links(segmentText('From §7.22–7.24 and see 4A•6-7 §7 para 29', index, { chapter: '4A' }))
    expect(l[0]).toMatchObject({ id: 'p4a07', focus: { kind: 'para', list: [22, 23, 24] } })
    expect(l[1]).toMatchObject({ id: 'p4a07', focus: { kind: 'para', list: [29] } })
  })
  it('does not treat page or figure numbers as sections', () => {
    expect(links(segmentText('§13.7, p 4A.07–4A.07; fig 97.25', index))).toEqual([])
  })
  it('gives non-Haynes manuals no chapter for bare "section N"', () => {
    expect(procedureChapter({ title: 'MR307 2.08 JB3 gearbox', sources: [] }, [])).toBeNull()
    expect(procedureChapter({ title: 'Plan', sources: [] }, [{ source_ref: 'H9' }])).toBe('9')
  })
  it('indexes other Renault books by their section number', () => {
    const idx = buildRefIndex([{ id: 'jb', title: 'MRJB 21.02 Oil capacities', sources: [] }])
    expect(links(segmentText('(procedure 21.02)', idx))[0].id).toBe('jb')
  })
})
