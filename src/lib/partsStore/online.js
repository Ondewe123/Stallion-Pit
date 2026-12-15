import { initialStock, storageKey } from './sample'

const table='parts_store_catalogues'
const fields='stock,revision'
export class StockConflict extends Error {
  constructor() {super('The catalogue changed on another device. Refresh and check before retrying.');this.name='StockConflict'}
}
function result({data,error}) {
  if(error) throw error
  return data
}
export async function loadStock(db,userId) {
  return result(await db.from(table).select(fields).eq('user_id',userId).maybeSingle()) ||
    {stock:initialStock(false),revision:0}
}
export async function saveStock(db,userId,revision,stock) {
  // Keep below DB limit, including PostgreSQL's serialized spacing overhead.
  if(new TextEncoder().encode(JSON.stringify(stock)).byteLength>11000000) {
    throw Error('The catalogue is too large for this save. Try adding the part without a large photo.')
  }
  const q=db.from(table)
  const response=await (revision===0?q.insert({user_id:userId,stock,revision:1}):
    q.update({stock,revision:revision+1}).eq('user_id',userId).eq('revision',revision)).select(fields).maybeSingle()
  if(response.error?.code==='23505'||(!response.error&&!response.data)) throw new StockConflict()
  return result(response)
}
const id=v=>typeof v==='string'&&/^[A-Za-z0-9-]{1,64}$/.test(v)
const str=(v,max=120)=>typeof v==='string'&&v.length<=max
export function readLegacyTrial(local,userId) {
  try {
    const s=JSON.parse(local.getItem(storageKey(userId,false)))
    if(!Array.isArray(s?.boxes)||!s.boxes.length||!Array.isArray(s.parts)||!Array.isArray(s.history)||!Number.isInteger(s.next)) return null
    const ids=new Set(),codes=new Set()
    for(const b of s.boxes) {
      if(!b||!id(b.id)||ids.has(b.id)||typeof b.code!=='string'||!/^BOX-\d{3,9}$/.test(b.code)||codes.has(b.code)
        ||!str(b.name)||!b.name.trim()||!str(b.shelf)) return null
      ids.add(b.id);codes.add(b.code)
    }
    if(s.next>1000000000 || s.boxes.some(b=>Number(b.code.slice(4))>=s.next)) return null
    const parts=new Set()
    for(const p of s.parts) {
      if(!p||!id(p.id)||parts.has(p.id)||!ids.has(p.box)||!str(p.name)||!p.name.trim()||!Number.isInteger(p.quantity)||p.quantity<1||p.quantity>9999
        ||!['donor','number','condition'].every(key=>p[key]===undefined||str(p[key]))
        ||(p.photo!==undefined&&(!str(p.photo,980000)||(p.photo&&!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p.photo))))) return null
      parts.add(p.id)
    }
    const history=new Set()
    for(const h of s.history) {
      if(!h||!id(h.id)||history.has(h.id)||!['add','move','take'].includes(h.kind)||!str(h.name)||!str(h.note,500)
        ||!Number.isInteger(h.quantity)||h.quantity<1||h.quantity>9999||!str(h.now,64)||!Number.isFinite(Date.parse(h.now))
        ||(h.from&&!ids.has(h.from))||(h.to&&!ids.has(h.to))) return null
      history.add(h.id)
    }
    return {boxes:s.boxes,parts:s.parts,history:s.history,next:s.next}
  } catch {return null}
}
