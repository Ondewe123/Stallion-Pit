import { describe, expect, it } from 'vitest'
import {
  centreOn, clampView, componentNets, decodeColour, decodeSize, fitHeight, hitTest, legendFor, linkedNets, locationsFor,
  netAt, netForToken, netInfo, searchNames, searchOtherDiagrams, searchTokens, splitPin, toDiagram, trackAt, zoomAt, placeLabel, rowAt,
  hasRealColours, insulation, INSULATION, textOnlyMarkup, wirePieces,
} from './model.js'

// A made-up two-sheet strip (no real circuit): two wires joined by a boxed track link.
const d = {
  w: 200, h: 100,
  tracks: { 1: 10, 2: 30, 3: 110, 4: 130 },
  tokens: [
    { t: 'X12', x: 20, y: 20, k: 'part', p: 0, big: true },
    { t: 'T4z/2', x: 24, y: 50, k: 'pin', p: 0 },
    { t: 'T4z/3', x: 44, y: 50, k: 'pin', p: 0 },
    { t: 'br/gr', x: 14, y: 40, k: 'colour', p: 0 },
    { t: '0,35', x: 14, y: 34, k: 'size', p: 0 },
    { t: 'X12', x: 120, y: 20, k: 'part', p: 1, big: true },
  ],
  nets: [
    { r: [[20, 25, 2.5, 60, 1]], labels: ['br/gr', '0,35', 'T4z/2'], ends: [{ at: '2' }, { at: 'T4z/2' }], splices: ['A9'] },
    { r: [[120, 25, 2.5, 60, 1], [120, 85, 20, 0, 0]], labels: ['sw'], ends: [{ at: 'X12' }], splices: [] },
    { r: [[40, 25, 2.5, 60, 1]], labels: ['T4z/3'], ends: [], splices: [] },
  ],
  refs: [
    { x: 21, y: 92, to: 3, from: 1, mate: 1, net: 0 },
    { x: 121, y: 92, to: 1, from: 3, mate: 0, net: 1 },
  ],
  legend: [
    { title: 'a', items: [{ code: 'X12', desc: 'Test unit on sheet 1' }, { code: 'T4z', desc: '4-pin connector' }] },
    { title: 'b', items: [{ code: 'X12', desc: 'Test unit on sheet 2' }] },
  ],
}

describe('wiring codes', () => {
  it('decodes VW wire colours and sizes', () => {
    expect(decodeColour('br/gr')).toBe('brown with grey stripe')
    expect(decodeColour('sw')).toBe('black')
    expect(decodeColour('xx')).toBeNull()
    expect(decodeColour('T11c')).toBeNull()
    expect(decodeSize('0,35')).toBe('0.35 mm²')
    expect(decodeSize('T121')).toBeNull()
  })
  it('splits connector pins', () => {
    expect(splitPin('T11c/7')).toEqual({ connector: 'T11c', pin: '7' })
    expect(splitPin('T121/34')).toEqual({ connector: 'T121', pin: '34' })
    expect(splitPin('J687')).toBeNull()
  })
})

describe('search', () => {
  it('a connector finds all of its pins, exact matches first', () => {
    expect(searchTokens(d, 't4z').map(h => h.t)).toEqual(['T4z/2', 'T4z/3'])
    expect(searchTokens(d, 'X12').map(h => h.page)).toEqual([0, 1])
    expect(searchTokens(d, 'T4z/3')[0].t).toBe('T4z/3')
    expect(searchTokens(d, '')).toEqual([])
  })
  it('reports the track under each hit', () => {
    expect(trackAt(d, 18)).toBe(1)
    expect(searchTokens(d, 'X12')[1].track).toBe(3)
  })
  it('legend prefers the tapped sheet', () => {
    expect(legendFor(d, 'X12', 1).desc).toBe('Test unit on sheet 2')
    expect(legendFor(d, 'X12', 0).desc).toBe('Test unit on sheet 1')
    expect(legendFor(d, 'Q1', 0)).toBeNull()
  })
})

describe('wires', () => {
  it('finds the wire under a tap and the wire a label belongs to', () => {
    expect(netAt(d, 21, 60)).toBe(0)
    expect(netAt(d, 80, 60)).toBe(-1)
    expect(netForToken(d, d.tokens[3])).toBe(0)      // colour label beside wire 0
    expect(netForToken(d, d.tokens[2])).toBe(2)      // pin label beside wire 2
    expect(netForToken(d, d.tokens[0])).toBe(-1)     // a part is not a wire
  })
  it('follows boxed track links both ways', () => {
    expect(linkedNets(d, 0).sort()).toEqual([0, 1])
    expect(linkedNets(d, 1).sort()).toEqual([0, 1])
    expect(linkedNets(d, 2)).toEqual([2])
    expect(linkedNets(d, -1)).toEqual([])
  })
  it('summarises a wire', () => {
    const i = netInfo(d, 0)
    expect(i.colours).toEqual(['br/gr'])
    expect(i.sizes).toEqual(['0,35'])
    expect(i.pins).toEqual(['T4z/2'])
    expect(i.splices).toEqual(['A9'])
    expect(i.jumps).toEqual([{ from: 1, to: 3, mate: 1 }])
  })
  it('a tap prefers a track box, then text, then the wire', () => {
    expect(hitTest(d, 21, 90, 6)).toEqual({ type: 'ref', ref: 0 })
    expect(hitTest(d, 21, 60, 6)).toEqual({ type: 'net', net: 0 })
    expect(hitTest(d, 26, 18, 6)).toEqual({ type: 'token', token: 0 })
    expect(hitTest(d, 80, 5, 6)).toBeNull()
  })
})

describe('pan and zoom', () => {
  it('fits the strip height and keeps it in view', () => {
    const v = fitHeight(d, 400, 200)
    expect(v.s).toBe(2)
    const c = clampView({ s: 100, tx: 0, ty: 0 }, d, 400, 200)
    expect(c.s).toBe(14)
  })
  it('zooms about a fixed screen point', () => {
    const v = { s: 2, tx: 10, ty: 20 }
    const z = zoomAt(v, 2, 110, 120)
    const before = toDiagram(v, 110, 120), after = toDiagram(z, 110, 120)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })
  it('centres a diagram point', () => {
    const v = centreOn(50, 40, 300, 200, 3)
    const p = toDiagram(v, 150, 100)
    expect(p.x).toBeCloseTo(50); expect(p.y).toBeCloseTo(40)
  })
})

describe('fitting locations', () => {
  const locs = {
    codes: { T6n: [['806', 2, 0]], 12: [['801', 1, 0]] },
    pages: [
      { no: '806', title: 'Coupling stations', subs: [
        { sub: 2, imgs: ['a.png'], items: [{ n: '10', title: 'Bulkhead station', codes: ['T6n'], goto: [5], notes: [] }] },
        { sub: 5, imgs: ['b.png'], items: [] },
      ] },
      { no: '801', title: 'Earth points', subs: [{ sub: 1, imgs: ['c.png'], items: [{ n: '12', title: 'Earth point left', codes: ['12'], goto: [], notes: [] }] }] },
    ],
  }
  it('gives the overview picture, item number and the detail page', () => {
    const [e] = locationsFor('T6n', locs)
    expect(e.item.n).toBe('10')
    expect(e.overview).toEqual(['a.png'])
    expect(e.details.map(s => s.sub)).toEqual([5])
    expect(locationsFor('12', locs)[0].pageTitle).toBe('Earth points')
    expect(locationsFor('T99', locs)).toEqual([])
    expect(locationsFor('T6n', null)).toEqual([])
  })
})

describe('search by name', () => {
  it('finds parts by words in their legend name', () => {
    expect(searchNames(d, 'test unit').map(n => n.code)).toEqual(['X12'])
    expect(searchNames(d, 'connector').map(n => n.code)).toEqual(['T4z'])
    expect(searchNames(d, 'unit missing')).toEqual([])
    const hits = searchTokens(d, 'test unit')
    expect(hits.map(h => h.t)).toEqual(['X12', 'X12'])
    expect(hits[0].name).toBe('Test unit on sheet 1')
  })
  it('maps everyday names to legend words', () => {
    const dd = { ...d, legend: [{ items: [{ code: 'J9', desc: 'Throttle valve module' }, { code: 'G9', desc: 'Lambda probe' }] }] }
    expect(searchNames(dd, 'throttle body').map(n => n.code)).toEqual(['J9'])
    expect(searchNames(dd, 'O2 sensor').map(n => n.code)).toEqual(['G9'])
  })
  it('lists other diagrams that have the part', () => {
    const index = { diagrams: [
      { no: '1', label: 'Engine', names: [['B', 'Starter']] },
      { no: '2', label: 'Basic', names: [['H1', 'Horn or dual tone horn'], ['B', 'Starter']] },
    ] }
    expect(searchOtherDiagrams(index, 'horn', '1').map(g => g.no)).toEqual(['2'])
    expect(searchOtherDiagrams(index, 'starter', '1').map(g => g.no)).toEqual(['2'])
    expect(searchOtherDiagrams(index, 'H1', '1')[0].found).toEqual([['H1', 'Horn or dual tone horn']])
  })
})

describe('part wires', () => {
  it('finds coloured wires that end next to a part label', () => {
    const dd = {
      tokens: [{ t: 'G9', x: 100, y: 50, k: 'part' }],
      nets: [
        { r: [[100, 60, 2, 40, 1]], labels: ['sw'], ends: [{ x: 101, y: 62, at: '1' }] },
        { r: [[300, 60, 2, 40, 1]], labels: ['ro'], ends: [{ x: 301, y: 62, at: '2' }] },
        { r: [[96, 60, 2, 40, 1]], labels: [], ends: [{ x: 97, y: 62, at: 'M' }] },
        { r: [[90, 60, 2, 40, 1]], labels: ['gn'], ends: [{ x: 91, y: 62, at: 'T4/1' }] },
      ],
    }
    expect(componentNets(dd, 0)).toEqual([0])
  })
})

describe('Mercedes grid places', () => {
  const mb = { no: '00.19-2000F', tracks: { 1: 10, 2: 30, 3: 50 }, rows: { A: 10, B: 40, C: 70 }, legend: [{ pg: '00.19-2000F', items: [] }] }
  it('names the WIS grid square', () => {
    expect(rowAt(mb, 44)).toBe('B')
    expect(placeLabel(mb, 31, 68, 0)).toBe('grid 2C')
  })
  it('keeps track and page for ElsaWin sheets', () => {
    expect(placeLabel({ no: 52, tracks: { 1: 10 }, legend: [{ pg: 3, items: [] }] }, 12, 5, 0)).toBe('track 1 · page 52/3')
  })
})

describe('real wire colours', () => {
  // Made-up sheet: one upright wire through an in-line connector (pin label beside it at y 53.5),
  // labelled 'sw' above and 'ge/gn' below, and an elbow continuing the top part sideways.
  const strip = {
    w: 100, h: 120, sheets: [{ x: 0, w: 100 }], markup: '<g><defs><path id="a" d="M0,0"/></defs><path d="M1,1"/><use href="#a"/><text x="1" y="2">T2/1</text></g>',
    tokens: [
      { t: 'sw', x: 12, y: 30, k: 'colour', p: 0 },
      { t: 'ge/gn', x: 12, y: 80, k: 'colour', p: 0 },
      { t: 'T2/1', x: 13, y: 57, k: 'pin', p: 0 },
    ],
    nets: [{ r: [[10, 10, 2, 90, 1], [10, 8, 40, 2, 1]], labels: ['sw', 'ge/gn'], ends: [] }],
  }

  it('splits a wire at an in-line connector so each side keeps its own label', () => {
    const p = wirePieces(strip)
    const upright = p.filter(x => x.k === 0).sort((a, b) => a.r[1] - b.r[1])
    expect(upright.map(x => x.code)).toEqual(['sw', 'ge/gn'])
    expect(upright[0].r[1] + upright[0].r[3]).toBeCloseTo(53.5)
  })

  it('runs a colour along touching pieces of the same wire', () => {
    expect(wirePieces(strip).find(x => x.k === 1).code).toBe('sw')
  })

  it('paints only diagrams that print colour codes', () => {
    expect(hasRealColours(strip)).toBe(true)
    expect(hasRealColours({ ...strip, tokens: strip.tokens.filter(t => t.k !== 'colour') })).toBe(false)
    expect(wirePieces({ ...strip, tokens: strip.tokens.filter(t => t.k !== 'colour') })).toEqual([])
  })

  it('Mercedes WIS: a sideways label paints the lines on both sides of its gap, not the box', () => {
    // made-up sheet: a line broken at y 40-60 for a sideways 'gn/vi' label, a connector box,
    // and a parallel wire 10 units to the right that must stay unpainted
    const wis = {
      w: 100, h: 100, markup: '',
      tokens: [{ t: 'gn/vi', x: 42.5, y: 52, k: 'colour', p: 0, r: 90 }],
      nets: [
        { r: [[50, 10, 0, 30, 0], [48, 8, 2.5, 2.5, 0]], ends: [] },
        { r: [[50, 60, 0, 30, 0]], ends: [] },
        { r: [[60, 10, 0, 80, 0]], ends: [] },
      ],
    }
    const p = wirePieces(wis)
    expect(p.map(x => [x.net, x.code]).sort()).toEqual([[0, 'gn/vi'], [1, 'gn/vi']])
  })

  it('maps codes to main colour and stripe', () => {
    expect(insulation('ge/gn')).toEqual([INSULATION.ge, INSULATION.gn])
    expect(insulation('sw')).toEqual([INSULATION.sw, null])
    expect(decodeColour('nf')).toBe('natural (uncoloured)')
  })

  it('keeps only the labels for the layer drawn on top', () => {
    expect(textOnlyMarkup(strip.markup)).toBe('<g><text x="1" y="2">T2/1</text></g>')
  })
})
