import { expect, it, vi } from 'vitest'
import { loadStock, saveStock, readLegacyTrial, StockConflict } from './online'
import { initialStock, sample, storageKey } from './sample'

function setup() {
  const chain={}
  for(const op of ['select','eq','update','insert']) chain[op]=vi.fn(()=>chain)
  chain.maybeSingle=vi.fn()
  return { db:{from:vi.fn(()=>chain)}, chain }
}
it('loads only the signed-in owners stock, and starts empty without creating a row', async () => {
  const {db,chain}=setup()
  chain.maybeSingle.mockResolvedValueOnce({data:null,error:null})
  expect(await loadStock(db,'chris')).toEqual({stock:initialStock(false),revision:0})
  expect(chain.eq).toHaveBeenCalledWith('user_id','chris')
  expect(chain.insert).not.toHaveBeenCalled()
})
it('uses the owner and revision in an atomic compare-and-set', async () => {
  const {db,chain}=setup(), stock=sample()
  chain.maybeSingle.mockResolvedValueOnce({data:{stock,revision:8},error:null})
  expect(await saveStock(db,'chris',7,stock)).toEqual({stock,revision:8})
  expect(chain.update).toHaveBeenCalledWith({stock,revision:8})
  expect(chain.eq.mock.calls).toEqual([['user_id','chris'],['revision',7]])
})
it('rejects a concurrent edit or racing insert instead of overwriting it',async () => {
  const {db,chain}=setup()
  chain.maybeSingle.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({error:{code:'23505'}})
  for (const r of [1,0]) await expect(saveStock(db,'chris',r,sample())).rejects.toBeInstanceOf(StockConflict)
  expect(chain.insert).toHaveBeenCalledWith({user_id:'chris',stock:sample(),revision:1})
})
it('preserves trial box IDs, but does not load the old preview stock key or corrupt data', () => {
  const m=new Map([[storageKey('chris',true),JSON.stringify(sample())]])
  const local={getItem:k=>m.get(k)}
  expect(readLegacyTrial(local,'chris')).toBeNull()
  m.set(storageKey('chris',false),JSON.stringify({ ...sample(), boxes:[{id:'real-box',code:'BOX-001',name:'My box',shelf:''}],parts:[],history:[]}))
  expect(readLegacyTrial(local,'chris').boxes[0].id).toBe('real-box')
  m.set(storageKey('chris',false),JSON.stringify({...sample(),parts:[{id:'p1',box:'nowhere',name:'Loose',quantity:1}]}))
  expect(readLegacyTrial(local,'chris')).toBeNull()
})
