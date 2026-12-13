import { describe, expect, it } from 'vitest'
import { searchPages } from './pages'

const pages = [
  { id: 'a', group: 'Engine', title: 'Injection wiring diagram', text: 'knock sensor', pins: [['20', 'Switched + (ignition on)'], ['32', 'Common earth: air, coolant']] },
  { id: 'b', group: 'Switches', title: 'Ignition switch', text: 'Track Allocation\n1 + before ignition\n2 Starter' },
  { id: 'c', group: 'Lights', title: 'Rear light', text: '1 Earth\n2 Tail light' },
]

describe('searchPages', () => {
  it('needs every word somewhere on the page', () => {
    expect(searchPages(pages, 'earth').map(h => h.p.id)).toEqual(['a', 'c'])
    expect(searchPages(pages, 'earth coolant').map(h => h.p.id)).toEqual(['a'])
  })
  it('ranks title matches first and returns the matching line', () => {
    const hits = searchPages(pages, 'ignition')
    expect(hits[0].p.id).toBe('b')
    expect(hits.find(h => h.p.id === 'a').line).toBe('Pin 20 Switched + (ignition on)')
  })
  it('returns nothing for an empty query', () => {
    expect(searchPages(pages, '  ')).toEqual([])
  })
})
