import { expect, it } from 'vitest'
import { sample, transact, findParts, boxLink, scanPath } from './sample'
const act = (state, change) => transact(state, change, { now:'2026-12-15T12:00:00Z', id:'new-id' })
it('creates a box and a part with no donor car or part number', () => {
  const s=act(sample(),{kind:'box', name:'Miscellaneous', shelf:'Shelf D'})
  const t=act(s,{kind:'add', box:'new-id', name:'Old filter housing'})
  expect(t.parts.at(-1)).toMatchObject({name:'Old filter housing', box:'new-id', quantity:1, donor:''})
  expect(findParts(t,'filter shelf d')[0].boxDetails.shelf).toBe('Shelf D')
})
it('takes out one by default, preserves history, and refuses excess', () => {
  const s=sample(), target=s.parts.find(p=>p.quantity===4)
  expect(act(s,{kind:'take', part:target.id}).parts.find(p=>p.id===target.id).quantity).toBe(3)
  expect(act(s,{kind:'take', part:target.id}).history[0]).toMatchObject({kind:'take', quantity:1, note:''})
  expect(()=>act(s,{kind:'take',part:target.id,quantity:5})).toThrow()
  expect(target.quantity).toBe(4)
})
it('moves a partial quantity and retains the shelf on other records', () => {
  const s=sample(), p=s.parts.find(p=>p.quantity===4), box=s.boxes.find(b=>b.id!==p.box)
  const t=act(s,{kind:'move',part:p.id,box:box.id,quantity:2,note:'Group together'})
  expect(t.parts.find(x=>x.id===p.id).quantity).toBe(2)
  expect(t.parts.find(x=>x.id==='new-id')).toMatchObject({quantity:2,box:box.id,name:p.name})
  expect(t.history[0]).toMatchObject({kind:'move',quantity:2,to:box.id,note:'Group together'})
})
it('has stable QR URLs independent of box name or shelf and rejects external login redirect input', () => {
  const s=sample(), b=s.boxes[0]
  const t=act(s,{kind:'shelf',box:b.id,shelf:'Shelf K'})
  const url=boxLink('https://preview.example',t.boxes[0].id)
  expect(url).toBe(boxLink('https://preview.example',b.id))
  expect(scanPath(new URL(url).pathname)).toBe(new URL(url).pathname)
  expect(scanPath('//other.example')).toBe('')
  expect(scanPath('/parts-store/../else')).toBe('')
})

it('keeps live trial stock empty and separate from existing preview stock', async () => {
  const { initialStock, storageKey } = await import('./sample')
  expect(initialStock(false)).toEqual({ boxes: [], parts: [], history: [], next: 1 })
  expect(initialStock(true).boxes.length).toBe(3)
  expect(storageKey('user-1', false)).not.toBe(storageKey('user-1', true))
  expect(storageKey('user-1', false)).not.toBe(storageKey('user-2', false))
})
