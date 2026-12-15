import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { useAuth } from '../contexts/AuthContext'
import { boxLink, findParts, initialStock, storageKey, storePath, transact } from '../lib/partsStore/sample'
import '../styles/parts-store.css'

const fallback = 'Shelf not set'
const kinds = { add: 'Added', take: 'Took out', move: 'Moved' }
const partsStorePreview = import.meta.env.DEV || __PARTS_STORE_PREVIEW__ ||
  /^stallion-pit-git-kitt-parts-[a-z0-9-]*\.vercel\.app$/.test(window.location.hostname)

function read(key) {
  try {
    const state = JSON.parse(localStorage.getItem(key))
    if (Array.isArray(state?.boxes) && Array.isArray(state.parts) && Array.isArray(state.history) && Number.isInteger(state.next)) return state
  } catch { /* missing or unavailable demo storage */ }
  return initialStock(partsStorePreview)
}

function Label({ box }) {
  const url = boxLink(window.location.origin, box.id)
  const [image, setImage] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    QRCode.toString(url,{type:'svg',width:420,margin:4,errorCorrectionLevel:'M'})
      .then(src=>{ if(active)setImage('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(src)) },()=>{ if(active)setError(true) })
    return () => { active=false }
  },[url])
  return <section className="store-label" aria-label="Box QR label">
    <article className="store-sticker">
      <b>{box.code}</b><span>{box.name}</span>
      {image ? <img width="145" height="145" src={image} alt={`QR label for ${box.code}`}/> : <p>{error?'QR could not load. Use the box link.':'Preparing QR…'}</p>}
      <small>STALLION PIT · {partsStorePreview?'SAMPLE LABEL':'BROWSER TRIAL'}</small>
    </article>
    <div className="store-actions store-print-controls">
      <button type="button" className="row-btn" disabled={!image} onClick={()=>window.print()}>Print label</button>
      {image && <a className="row-btn" href={image} download={`${box.code}.svg`}>Save QR image</a>}
      <a href={url}>Open box link</a>
    </div>
  </section>
}
function ChangeForm({ edit, box, state, onSave, onCancel }) {
  const form = useRef(null)
  useEffect(()=>{form.current?.scrollIntoView?.({block:'nearest'})},[])
  const [photo,setPhoto]=useState('')
  const [pending,setPending]=useState(false)
  const [problem,setProblem]=useState('')
  const part=state.parts.find(p=>p.id===edit.part)
  const title={box:'New box', add:'Add part', shelf:'Change shelf', take:'Take out', move:'Move part'}[edit.kind]
  function photoChanged(e) {
    const f=e.target.files?.[0]
    if(!f){setPhoto('');return}
    if(f.size>650000 || !['image/png','image/jpeg','image/webp'].includes(f.type)){
      setPhoto('');setProblem('Use a JPEG, PNG or WebP up to 650 KB for this preview.');return
    }
    const reader=new FileReader()
    setProblem('');setPending(true)
    reader.onload=()=>{setPhoto(String(reader.result));setPending(false)}
    reader.onerror=()=>{setProblem('Could not read that photo.');setPending(false)}
    reader.readAsDataURL(f)
  }
  return <form ref={form} className="card store-form" onSubmit={e=>{
    e.preventDefault()
    const fields=Object.fromEntries(new FormData(e.currentTarget))
    onSave({...fields,kind:edit.kind,box:edit.kind==='move'?fields.box:box?.id,part:edit.part,photo})
  }}>
    <h3>{title}{part?`: ${part.name}`:''}</h3>
    {['add','box'].includes(edit.kind)&&<label>{edit.kind==='box'?'Box name':'Part name'}<input name="name" required maxLength="120" autoFocus /></label>}
    {['box','shelf'].includes(edit.kind)&&<label>Shelf or location<input name="shelf" defaultValue={edit.kind==='shelf'?box.shelf:''} placeholder="e.g. Garage shelf B" maxLength="120"/></label>}
    {['add','move','take'].includes(edit.kind)&&<label>Quantity<input name="quantity" type="number" min="1" max={part?.quantity??9999} step="1" defaultValue="1" required inputMode="numeric"/></label>}
    {edit.kind==='add'&&<details><summary>Optional details and photo</summary>
      <div className="store-form">
        <label>Donor car<input name="donor" placeholder="Leave blank if unknown" maxLength="120"/></label>
        <label>Part number<input name="number" maxLength="120"/></label>
        <label>Condition<select name="condition" defaultValue=""><option value="">Not recorded</option><option>Used</option><option>Untested</option><option>New</option><option>Needs repair</option><option>For salvage</option></select></label>
        <label>Photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={photoChanged}/></label>
        {photo&&<img className="store-photo" alt="Photo to add" src={photo}/>}
      </div>
    </details>}
    {edit.kind==='move'&&<label>Move to<select name="box" required defaultValue=""><option value="" disabled>Choose a box</option>
      {state.boxes.filter(b=>b.id!==box.id).map(b=><option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}</select></label>}
    {['move','take'].includes(edit.kind)&&<label>Note (optional)<input name="note" placeholder="e.g. Used on the Polo" maxLength="500"/></label>}
    {problem&&<p role="alert">{problem}</p>}
    <div className="store-actions"><button type="button" className="row-btn" onClick={onCancel}>Cancel</button>
      <button className="btn-primary store-submit" disabled={pending}>{title}</button></div>
  </form>
}
export default function PartsStore() {
  const {user}=useAuth()
  return <Store key={user.id} storageKey={storageKey(user.id, partsStorePreview)}/>
}
function Store({storageKey}) {
  const {boxId}=useParams()
  const navigate=useNavigate()
  const [state, setState]=useState(()=>read(storageKey))
  const [query,setQuery]=useState('')
  const [locate,setLocate]=useState('')
  const [edit,setEdit]=useState(null)
  const [label,setLabel]=useState(false)
  const [status,setStatus]=useState('')
  const [problem,setProblem]=useState('')
  useEffect(()=>{setEdit(null);setLabel(false);setProblem('');setStatus('')},[boxId])
  const box=state.boxes.find(x=>x.id===boxId)
  const path=id=>`${storePath}/${id}`
  const count=id=>state.parts.filter(p=>p.box===id).reduce((total,p)=>total+p.quantity,0)
  function open(change) {setLabel(false);setProblem('');setEdit(change)}
  function save(change) {
    try {
      const next=transact(read(storageKey),change)
      localStorage.setItem(storageKey,JSON.stringify(next))
      setState(next);setEdit(null);setProblem('')
      if(change.kind==='box')navigate(path(next.boxes.at(-1).id))
      else setStatus(({shelf:'Shelf updated.',add:'Part added.',move:'Part moved.',take:'Quantity taken out.'})[change.kind]||'Saved.')
    } catch(e) {setProblem(e.name==='QuotaExceededError'?'Preview storage is full. Try a smaller photo.':e.message || 'Could not save the preview.')}
  }
  function jump(e) {
    e.preventDefault()
    const code=locate.trim().toUpperCase()
    const result=state.boxes.find(b=>b.code===code||b.code===`BOX-${code.padStart(3,'0')}`)
    if(result){setProblem('');navigate(path(result.id))}
    else setProblem('Box code not found. Check the label and try again.')
  }
  function exportStock() {
    const contents = JSON.stringify({ ...state, version: 1, exportedAt: new Date().toISOString() }, null, 2)
    const href = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = href
    link.download = 'stallion-pit-parts-store-backup.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
  const boxName=id=>state.boxes.find(b=>b.id===id)?.code||id
  const history=state.history.filter(h=>!box||h.from===box.id||h.to===box.id)
  return <main className="page store-page">
    <header className="store-header">
      <div><div className="store-eyebrow">STALLION PIT · {partsStorePreview?'PREVIEW':'BROWSER TRIAL'}</div><h1>{box ? box.code : 'Parts Store'}</h1>
      <p>{box ? `${box.name} · ${box.shelf||fallback}` : 'Find a box. Find the part.'}</p></div>
      <div className="store-actions">{boxId?<Link to={storePath} className="row-btn">All boxes</Link>:<button onClick={()=>open({kind:'box'})} className="btn-primary store-submit">New box</button>}</div>
    </header>
    <p className="store-demo">{partsStorePreview?'Sample stock only. Changes save in this browser, not to Stallion Pit or other devices. Print sample labels for testing only.':'This trial saves box contents only in this browser. They do not sync to other devices, and clearing browser data removes them. Try one box first; export a copy before relying on it.'} {state.boxes.length>0&&!partsStorePreview&&<button type="button" className="row-btn" onClick={exportStock}>Export backup</button>}</p>
    {problem&&<p className="form-error" role="alert">{problem}</p>}
    {status&&<p role="status">{status}</p>}
    {edit&&<ChangeForm key={edit.kind+edit.part} edit={edit} box={box} state={state} onSave={save} onCancel={()=>{setEdit(null);setProblem('')}}/>}
    {!boxId&&<>
      <section className="card store-search">
        <label>Find a part<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, part number, donor car or shelf"/></label>
        <form className="store-jump" onSubmit={jump}><label>Open box by label<input placeholder="BOX-003" value={locate} onChange={e=>setLocate(e.target.value)}/></label><button className="row-btn">Open box</button></form>
      </section>
      {query.trim() ? <section><h2>Search results</h2><div className="store-grid">
        {findParts(state,query).map(p=><Link key={p.id} className="card store-tile" to={path(p.box)}><strong>{p.name}</strong><span>{p.quantity} on hand · {p.boxDetails.code}</span><span>{p.boxDetails.shelf||fallback}{p.donor&&` · ${p.donor}`}</span></Link>)}
        {!findParts(state,query).length&&<p>No matching parts on hand.</p>}</div></section>
      : <section><h2>Boxes</h2>{!state.boxes.length&&<p>No boxes yet. Create a box to print its QR label and start cataloguing.</p>}<div className="store-grid">
        {state.boxes.map(b=><Link key={b.id} className="card store-tile" to={path(b.id)}>
          <span className="store-eyebrow">{b.code}</span><strong>{b.name}</strong><span>{b.shelf||fallback} · {count(b.id)} on hand</span>
        </Link>)}</div></section>}
    </>}
    {!!boxId&&!box&&<p>This box isn’t saved in this browser. Open the link on the browser where the box was created, or go back to All boxes.</p>}
    {box&&<>
      <div className="store-actions store-box-controls">
        <button className="btn-primary store-submit" onClick={()=>open({kind:'add'})}>Add part</button>
        <button className="row-btn" onClick={()=>open({kind:'shelf'})}>Change shelf</button>
        <button className="row-btn" aria-expanded={label} onClick={()=>{setLabel(!label);setEdit(null)}}>{label?'Hide QR label':'QR label'}</button>
      </div>
      {label&&<Label key={box.id} box={box}/>}
      <section className="store-contents"><h2>In this box <small>{count(box.id)} on hand</small></h2>
        {state.parts.filter(p=>p.box===box.id).map(p=><article key={p.id} className="card store-part">
          {p.photo&&<img className="store-photo" src={p.photo} alt="Part photo"/>}
          <div className="store-part-name"><strong>{p.name}</strong><div>{[p.number,p.donor,p.condition].filter(Boolean).join(' · ')||'Details not recorded'}</div></div>
          <span className="store-count">{p.quantity}</span>
          <div className="store-actions"><button className="row-btn" onClick={()=>open({kind:'take',part:p.id})}>Take out</button>
          <button className="row-btn" disabled={state.boxes.length<2} onClick={()=>open({kind:'move',part:p.id})}>Move</button></div>
        </article>)}
        {!count(box.id)&&<p>Nothing in this box yet.</p>}
      </section>
    </>}
    <details className="card store-history"><summary>Movement history · {history.length}</summary>
      {history.length?<ul>{history.map(h=><li key={h.id}><strong>{kinds[h.kind]} {h.quantity} × {h.name}</strong>
        {h.from&&` · from ${boxName(h.from)}`}{h.to&&` · to ${boxName(h.to)}`}<br/>
        <small><time dateTime={h.now}>{new Date(h.now).toLocaleString()}</time>{h.note&&` · ${h.note}`}</small></li>)}</ul>:<p>No movements recorded yet.</p>}
    </details>
  </main>
}
