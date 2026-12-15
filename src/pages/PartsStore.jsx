import { cloneElement, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { useAuth } from '../contexts/AuthContext'
import { boxLink, findParts, initialStock, storePath, transact } from '../lib/partsStore/sample'
import { supabase } from '../lib/supabase'
import { loadStock, readLegacyTrial, saveStock, StockConflict } from '../lib/partsStore/online'
import '../styles/parts-store.css'

const fallback = 'Shelf not set'
const kinds = { add: 'Added', take: 'Took out', move: 'Moved' }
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
      <small>STALLION PIT · PARTS STORE</small>
    </article>
    <div className="store-actions store-print-controls">
      <button type="button" className="row-btn" disabled={!image} onClick={()=>window.print()}>Print label</button>
      {image && <a className="row-btn" href={image} download={`${box.code}.svg`}>Save QR image</a>}
      <a className="row-btn" href={url}>Open box link</a>
    </div>
  </section>
}
function StoreField({ label, children }) {
  const id=useId()
  return <div className="form-group">
    <label htmlFor={id}>{label}</label>
    {cloneElement(children,{id})}
  </div>
}
function ChangeForm({ edit, box, state, onSave, onCancel, saving }) {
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
      setPhoto('');setProblem('Use a JPEG, PNG or WebP up to 650 KB.');return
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
    <h3 className="form-section-title">{title}{part?`: ${part.name}`:''}</h3>
    {['add','box'].includes(edit.kind)&&<StoreField label={edit.kind==='box'?'Box name':'Part name'}><input name="name" required maxLength="120" autoFocus /></StoreField>}
    {['box','shelf'].includes(edit.kind)&&<StoreField label="Shelf or location"><input name="shelf" defaultValue={edit.kind==='shelf'?box.shelf:''} placeholder="e.g. Garage shelf B" maxLength="120"/></StoreField>}
    {['add','move','take'].includes(edit.kind)&&<StoreField label="Quantity"><input name="quantity" type="number" min="1" max={part?.quantity??9999} step="1" defaultValue="1" required inputMode="numeric"/></StoreField>}
    {edit.kind==='add'&&<details><summary>Optional details and photo</summary>
      <div className="store-form">
        <StoreField label="Donor car"><input name="donor" placeholder="Leave blank if unknown" maxLength="120"/></StoreField>
        <StoreField label="Part number"><input name="number" maxLength="120"/></StoreField>
        <StoreField label="Condition"><select name="condition" defaultValue=""><option value="">Not recorded</option><option>Used</option><option>Untested</option><option>New</option><option>Needs repair</option><option>For salvage</option></select></StoreField>
        <StoreField label="Photo"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={photoChanged}/></StoreField>
        {photo&&<img className="store-photo" alt="Photo to add" src={photo}/>}
      </div>
    </details>}
    {edit.kind==='move'&&<StoreField label="Move to"><select name="box" required defaultValue=""><option value="" disabled>Choose a box</option>
      {state.boxes.filter(b=>b.id!==box.id).map(b=><option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}</select></StoreField>}
    {['move','take'].includes(edit.kind)&&<StoreField label="Note (optional)"><input name="note" placeholder="e.g. Used on the Polo" maxLength="500"/></StoreField>}
    {problem&&<p role="alert">{problem}</p>}
    <div className="row-actions store-actions"><button type="button" className="row-btn" disabled={saving} onClick={onCancel}>Cancel</button>
      <button className="btn-primary store-submit" disabled={pending||saving}>{saving?'Saving…':title}</button></div>
  </form>
}
export default function PartsStore() {
  const {user}=useAuth()
  return <Store key={user.id} userId={user.id}/>
}
function Store({userId}) {
  const {boxId}=useParams()
  const navigate=useNavigate()
  const [record,setRecord]=useState(null)
  const [loadError,setLoadError]=useState(false)
  const [saving,setSaving]=useState(false)
  const busy=useRef(false)
  const state=record?.stock||initialStock(false)
  const [trial]=useState(()=>readLegacyTrial(window.localStorage,userId))
  const refresh=useCallback(async ()=>{
    if(busy.current) return
    try {
      const current=await loadStock(supabase,userId)
      setRecord(previous=>!previous||current.revision>=previous.revision?current:previous)
      setLoadError(false)
    } catch {
      setLoadError(true)
    }
  },[userId])
  useEffect(()=>{
    refresh()
    const focus=()=>refresh()
    const visible=()=>{if(document.visibilityState==='visible') refresh()}
    window.addEventListener('focus',focus)
    document.addEventListener('visibilitychange',visible)
    return ()=>{
      window.removeEventListener('focus',focus)
      document.removeEventListener('visibilitychange',visible)
    }
  },[refresh,boxId])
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
  async function apply(makeStock, done) {
    if(!record||loadError||busy.current) return
    busy.current=true
    setSaving(true);setProblem('')
    try {
      const next=makeStock(record.stock)
      const saved=await saveStock(supabase,userId,record.revision,next)
      setRecord(saved)
      done(saved.stock)
    } catch(e) {
      setProblem(e instanceof StockConflict?e.message:
        (e instanceof Error && !/fetch|network/i.test(e.message) ? e.message : 'Could not confirm the save. Refresh and check the stock before retrying.'))
    } finally {
      busy.current=false;setSaving(false)
    }
  }
  function save(change) {
    return apply(stock=>transact(stock,change),next=>{
      setEdit(null)
      if(change.kind==='box') navigate(path(next.boxes.at(-1).id))
      else setStatus(({shelf:'Shelf updated.',add:'Part added.',move:'Part moved.',take:'Quantity taken out.'})[change.kind]||'Saved.')
    })
  }
  function importTrial() {
    if(!trial || record?.revision!==0) return
    return apply(()=>trial,()=>{setStatus('Browser entries copied to your online catalogue. Existing QR labels still work.')})
  }
  function jump(e) {
    e.preventDefault()
    const code=locate.trim().toUpperCase()
    const result=state.boxes.find(b=>b.code===code||b.code===`BOX-${code.padStart(3,'0')}`)
    if(result){setProblem('');navigate(path(result.id))}
    else setProblem('Box code not found. Check the label and try again.')
  }
  function exportStock(stock=state, name='stallion-pit-parts-store-backup.json') {
    const contents = JSON.stringify({ ...stock, version: 1, exportedAt: new Date().toISOString() }, null, 2)
    const href = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = href
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
  const boxName=id=>state.boxes.find(b=>b.id===id)?.code||id
  const history=state.history.filter(h=>!box||h.from===box.id||h.to===box.id)
  return <main className="page store-page">
    <header className="page-header store-header">
      <div><h2>{box ? box.code : 'Parts Store'}</h2>
      <p className="page-sub">{box ? `${box.name} · ${box.shelf||fallback}` : 'Boxes, locations and stock movements'}</p></div>
      <div className="row-actions store-actions">{boxId?<Link to={storePath} className="row-btn">All boxes</Link>:<>{state.boxes.length>0&&<button type="button" className="row-btn" onClick={()=>exportStock()}>Export backup</button>}<button disabled={!record||loadError||saving} onClick={()=>open({kind:'box'})} className="btn-primary store-submit">New box</button></>}</div>
    </header>
    {loadError&&<p className="form-error" role="alert">Could not load your online catalogue. <button className="row-btn" onClick={refresh}>Retry</button></p>}
    {!record&&!loadError&&<p role="status">Loading your catalogue…</p>}
    {trial&&record&&trial.boxes.some(b=>!state.boxes.some(current=>current.id===b.id))&&
      <section className="card store-recovery">
        <strong>{trial.boxes.length} {trial.boxes.length===1?'box':'boxes'} from the previous browser trial</strong>
        <p>{record.revision===0?'Import them into your empty online catalogue to keep their existing QR labels.':
          'The online catalogue already has entries. Export a copy of the browser entries without overwriting anything online.'}</p>
        <div className="row-actions store-actions">
          {record.revision===0&&<button className="btn-primary store-submit" disabled={saving||loadError} onClick={importTrial}>Import browser entries</button>}
          <button className="row-btn" onClick={()=>exportStock(trial,'stallion-pit-browser-trial-backup.json')}>Export browser entries</button>
        </div>
      </section>}
    {problem&&<p className="form-error" role="alert">{problem}</p>}
    {status&&<p role="status">{status}</p>}
    {edit&&record&&!loadError&&<ChangeForm key={edit.kind+edit.part} edit={edit} box={box} state={state} onSave={save} saving={saving} onCancel={()=>{setEdit(null);setProblem('')}}/>}
    {record&&!loadError&&!boxId&&<>
      <section className="card store-search">
        <StoreField label="Find a part"><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, part number, donor car or shelf"/></StoreField>
        <form className="store-jump" onSubmit={jump}><StoreField label="Open box by label"><input placeholder="BOX-003" value={locate} onChange={e=>setLocate(e.target.value)}/></StoreField><button className="row-btn">Open box</button></form>
      </section>
      {query.trim() ? <section><h2 className="form-section-title">Search results</h2><div className="store-grid">
        {findParts(state,query).map(p=><Link key={p.id} className="card store-tile" to={path(p.box)}><strong>{p.name}</strong><span>{p.quantity} on hand · {p.boxDetails.code}</span><span>{p.boxDetails.shelf||fallback}{p.donor&&` · ${p.donor}`}</span></Link>)}
        {!findParts(state,query).length&&<p>No matching parts on hand.</p>}</div></section>
      : <section><h2 className="form-section-title">Boxes</h2>{!state.boxes.length&&<p>No boxes yet. Create a box to print its QR label and start cataloguing.</p>}<div className="store-grid">
        {state.boxes.map(b=><Link key={b.id} className="card store-tile" to={path(b.id)}>
          <span className="badge badge-gold store-code">{b.code}</span><strong className="job-card-title">{b.name}</strong><span className="card-sub">{b.shelf||fallback} · {count(b.id)} on hand</span>
        </Link>)}</div></section>}
    </>}
    {record&&!loadError&&!!boxId&&!box&&<p>This box isn’t in your catalogue. Check that you’re signed into the right account, or go back to All boxes.</p>}
    {box&&!loadError&&<>
      <div className="store-actions store-box-controls">
        <button className="btn-primary store-submit" disabled={saving} onClick={()=>open({kind:'add'})}>Add part</button>
        <button className="row-btn" disabled={saving} onClick={()=>open({kind:'shelf'})}>Change shelf</button>
        <button className="row-btn" aria-expanded={label} onClick={()=>{setLabel(!label);setEdit(null)}}>{label?'Hide QR label':'QR label'}</button>
      </div>
      {label&&<Label key={box.id} box={box}/>}
      <section className="store-contents"><h2 className="form-section-title">In this box <small className="card-sub">{count(box.id)} on hand</small></h2>
        {state.parts.filter(p=>p.box===box.id).map(p=><article key={p.id} className="card store-part">
          {p.photo&&<img className="store-photo" src={p.photo} alt="Part photo"/>}
          <div className="store-part-name"><strong className="job-card-title">{p.name}</strong><div>{[p.number,p.donor,p.condition].filter(Boolean).join(' · ')||'Details not recorded'}</div></div>
          <span className="mono store-count">{p.quantity}</span>
          <div className="row-actions store-actions"><button className="row-btn" disabled={saving} onClick={()=>open({kind:'take',part:p.id})}>Take out</button>
          <button className="row-btn" disabled={saving||state.boxes.length<2} onClick={()=>open({kind:'move',part:p.id})}>Move</button></div>
        </article>)}
        {!count(box.id)&&<p>Nothing in this box yet.</p>}
      </section>
    </>}
    {record&&!loadError&&<details className="card store-history"><summary>Movement history · {history.length}</summary>
      {history.length?<ul>{history.map(h=><li key={h.id}><strong>{kinds[h.kind]} {h.quantity} × {h.name}</strong>
        {h.from&&` · from ${boxName(h.from)}`}{h.to&&` · to ${boxName(h.to)}`}<br/>
        <small><time dateTime={h.now}>{new Date(h.now).toLocaleString()}</time>{h.note&&` · ${h.note}`}</small></li>)}</ul>:<p>No movements recorded yet.</p>}
    </details>}
  </main>
}
