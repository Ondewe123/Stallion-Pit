import { describe, expect, it } from 'vitest'
import { nextViewAction } from './useSubView'

describe('nextViewAction', () => {
  it('pushes a new history entry when opening a sub-view from the list', () => {
    expect(nextViewAction([], 'list', 'edit', true)).toEqual({ type: 'push', stack: ['edit'] })
  })
  it('goes back one entry when returning to the view below', () => {
    expect(nextViewAction(['detail', 'edit'], 'list', 'detail', true)).toEqual({ type: 'back' })
    expect(nextViewAction(['edit'], 'list', 'list', true)).toEqual({ type: 'back' })
  })
  it('replaces instead when there is no history to go back to (opened by reload or link)', () => {
    expect(nextViewAction(['edit'], 'list', 'list', false)).toEqual({ type: 'replace', stack: [] })
  })
  it('does nothing when already on the view', () => {
    expect(nextViewAction(['editor'], 'list', 'editor', true)).toEqual({ type: 'none' })
    expect(nextViewAction([], 'list', 'list', true)).toEqual({ type: 'none' })
  })
  it('jumps straight to the list from a deep view without stacking', () => {
    expect(nextViewAction(['detail', 'edit'], 'list', 'list', true)).toEqual({ type: 'replace', stack: [] })
  })
})
