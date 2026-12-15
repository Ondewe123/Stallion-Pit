export const storePath = '/parts-store'
export const scanPath = path => typeof path === 'string' && /^\/parts-store(?:\/[a-zA-Z0-9-]{1,64})?$/.test(path) ? path : ''
export const boxLink = (origin,id) => new URL(`${storePath}/${encodeURIComponent(id)}`,origin).href
export const initialStock = demo => demo ? sample() : { boxes: [], parts: [], history: [], next: 1 }
export const storageKey = (userId, demo) => `stallion-parts-box-${demo ? 'demo' : 'trial'}-v1:${userId}`
const clean = (v,n=120) => String(v ?? '').trim().slice(0,n)
const qty = value => {
  const q=Number(value ?? 1)
  if (!Number.isSafeInteger(q) || q<1 || q>9999) throw Error('Enter a whole quantity from 1 to 9,999.')
  return q
}
export function sample() {
  return { boxes:[
    {id:'box-001',code:'BOX-001',name:'Engine spares',shelf:'Garage shelf A'},
    {id:'box-002',code:'BOX-002',name:'Electrical',shelf:'Garage shelf B'},
    {id:'box-003',code:'BOX-003',name:'Unsorted take-offs',shelf:'Garage shelf B'},
  ],parts:[
    {id:'sample-1',box:'box-001',name:'Throttle body',quantity:1,donor:'Mercedes C180',condition:'Used'},
    {id:'sample-2',box:'box-001',name:'Spark plugs',quantity:4,donor:'Mercedes C180',condition:'Used',number:'Sample only'},
    {id:'sample-3',box:'box-002',name:'Window switch',quantity:2,donor:'VW Polo',condition:'Untested'},
    {id:'sample-4',box:'box-003',name:'Brackets',quantity:3,donor:'',condition:'Untested'},
  ],history:[],next:4 }
}
export function transact(s, a, event={now:new Date().toISOString(),id:crypto.randomUUID()}) {
  const b=id=>s.boxes.find(box=>box.id===id)
  if(a.kind==='box') {
    const name=clean(a.name)
    if(!name) throw Error('Enter a box name.')
    return {...s,next:s.next+1,boxes:[...s.boxes,{id:event.id,code:`BOX-${String(s.next).padStart(3,'0')}`,name,shelf:clean(a.shelf)}]}
  }
  if(a.kind==='shelf') {
    if(!b(a.box)) throw Error('Box not found.')
    return {...s,boxes:s.boxes.map(box=>box.id===a.box?{...box,shelf:clean(a.shelf)}:box)}
  }
  const entry={...event,kind:a.kind,quantity:qty(a.quantity),note:clean(a.note,500)}
  if(a.kind==='add') {
    if(!b(a.box)) throw Error('Box not found.')
    const name=clean(a.name)
    if(!name) throw Error('Enter a part name.')
    const photo=typeof a.photo==='string' && a.photo.length<980000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(a.photo)?a.photo:''
    const p={id:event.id,box:a.box,name,quantity:entry.quantity,donor:clean(a.donor),number:clean(a.number),condition:clean(a.condition),photo}
    return {...s,parts:[...s.parts,p],history:[{...entry,name,to:a.box},...s.history]}
  }
  if(!['take','move'].includes(a.kind)) throw Error('Unsupported action.')
  const p=s.parts.find(part=>part.id===a.part)
  if(!p || entry.quantity>p.quantity) throw Error('There aren’t that many left in this box.')
  if(a.kind==='move' && (!b(a.box)||a.box===p.box)) throw Error('Choose a different box.')
  const parts=s.parts.flatMap(part=>part.id!==p.id?[part]:part.quantity===entry.quantity?[]:[{...part,quantity:part.quantity-entry.quantity}])
  if(a.kind==='move') parts.push({...p,id:event.id,quantity:entry.quantity,box:a.box})
  return {...s,parts,history:[{...entry,name:p.name,from:p.box,...(a.kind==='move'?{to:a.box}:{})},...s.history]}
}
export function findParts(s, query) {
  const tokens=clean(query,200).toLowerCase().split(/\s+/).filter(Boolean)
  return s.parts.flatMap(p=>{
    const b=s.boxes.find(x=>x.id===p.box)
    if (!b) return []
    const text=[p.name,p.number,p.donor,p.condition,b.code,b.name,b.shelf].join(' ').toLowerCase()
    return tokens.every(t=>text.includes(t))?[{...p,boxDetails:b}]:[]
  })
}
