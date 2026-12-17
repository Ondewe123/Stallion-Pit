import { useEffect, useId, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { listSharedSetupRuns } from '../lib/procedures/api'
import { readQueue, safeStorage } from '../lib/procedures/tickQueue'
import { runCandidate, sharedSetup } from '../lib/procedures/sharedSetup'
import { encodeFocus } from '../lib/manualRefs'

const fmt = new Intl.DateTimeFormat('en-KE',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
export default function SharedSetup({ active, title }) {
  const id=useId()
  const { vehicles }=useVehicle()
  const navigate=useNavigate()
  const [mode,setMode]=useState('same-vehicle')
  const [attempt,retry]=useState(0)
  const [read,setRead]=useState(null)
  const scope=(mode==='scanner' ? vehicles.map(v=>v.id) : [active.vehicle]).filter(Boolean).sort().join(',')
  useEffect(()=>{
    if (!scope) return
    let alive=true
    listSharedSetupRuns(scope.split(',')).then(({data,error})=>{
      if (!alive) return
      if (error) {setRead({scope,attempt,error:true}); return}
      const storage=safeStorage(window)
      setRead({scope,attempt,rows:data.map(r=>runCandidate(r,readQueue(storage,r.id))).filter(Boolean)})
    })
    return ()=>{alive=false}
  },[scope,attempt])
  const current=read?.scope===scope && read.attempt===attempt ? read : null
  const results=useMemo(()=>sharedSetup(active,current?.rows || [],mode),[active,current,mode])
  const car=key=>vehicles.find(v=>v.id===key)?.name || 'Vehicle'
  const thisPosture=Boolean(active.tools?.length || active.access?.length)
  return <section className="card proc-block shared-setup" aria-labelledby={id}>
    <div className="shared-setup-head">
      <div>
        <h3 id={id}>While you’re at it</h3>
        <p className="page-sub">Related open work · {mode==='scanner'?'Both cars':car(active.vehicle)}</p>
      </div>
      <div className="row-actions" role="group" aria-label="Match tasks by">
        <button type="button" className="row-btn" aria-pressed={mode==='same-vehicle'} onClick={()=>setMode('same-vehicle')}>This car</button>
        <button type="button" className="row-btn" aria-pressed={mode==='scanner'} onClick={()=>setMode('scanner')}>Scanner out</button>
      </div>
    </div>
    {current?.error ? <p className="shared-setup-empty">Couldn’t check open plans. <button type="button" className="row-btn" onClick={()=>retry(x=>x+1)}>Retry</button></p>
    : !current ? <p className="shared-setup-empty" role="status">Checking open plans…</p>
    : results.length ? <ul className="shared-setup-list">
      {results.map(task=><li key={task.id}>
        <div className="shared-setup-body">
          <strong>{task.title}</strong>
          <span className="shared-setup-meta">{car(task.vehicle)} · {task.reasons.join(' + ')}{task.due ? ' · Due '+fmt.format(new Date(task.due+'T00:00:00Z')) : ''}</span>
          {task.snag && <span className="shared-setup-meta">{task.snag}</span>}
        </div>
        <button type="button" className="row-btn" aria-label={'Open '+task.title} onClick={()=>navigate('/procedures/run/'+encodeURIComponent(task.id),{state:{refFrom:title,focus:encodeFocus({kind:'step',list:[task.stepNumber]})}})}>Open step {task.stepNumber}</button>
      </li>)}
    </ul> : <p className="shared-setup-empty" role="status">{mode==='same-vehicle'&&!thisPosture?'No shared setup listed for this plan. Scanner out checks both cars.':'No other open plans match this setup.'}</p>}
    {results.length>0 && <p className="proc-source">{mode==='scanner'?'Check scanner compatibility for each car. ':''}Opening a step won’t change either plan.</p>}
  </section>
}
