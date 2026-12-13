import { describe, it, expect } from 'vitest'
import { drawingSourceUrl, drawingStoragePath } from './copyDrawing.mjs'
import { storedDrawingPath } from './drawingUrl'

describe('drawing copy helpers', () => {
  it('only accepts catcar picture hosts and forces https', () => {
    expect(drawingSourceUrl('http://ci.catcar.info/mercedes_2017_11/BM/B01015000189.000113.png'))
      .toBe('https://ci.catcar.info/mercedes_2017_11/BM/B01015000189.000113.png')
    expect(drawingSourceUrl('https://images.ilcats.ru/getImage.php?x=1')).toBeNull()
    expect(drawingSourceUrl('https://169.254.169.254/latest')).toBeNull()
    expect(drawingSourceUrl('not a url')).toBeNull()
  })
  it('builds an owner-scoped storage path', () => {
    expect(drawingStoragePath('u1', 'c1', 'https://ci.catcar.info/renault_2017_01/dessins/00098647.png'))
      .toBe('u1/ipc/c1/renault_2017_01_dessins/00098647.png')
  })
  it('recognises stored drawings', () => {
    expect(storedDrawingPath('storage:u1/ipc/c1/a/b.png')).toBe('u1/ipc/c1/a/b.png')
    expect(storedDrawingPath('https://ci.catcar.info/x.png')).toBeNull()
    expect(storedDrawingPath(null)).toBeNull()
  })
})
