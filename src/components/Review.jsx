import { Link } from 'react-router-dom'
import {compareScans, forecasts, inspectFuel, missingCost, purchaseChecks, suggestions} from '../lib/intelligence'

export function FuelNotice({rows}) {
  const {flags,last,reference}=inspectFuel(rows)
  const f=flags.at(-1)
  if(!f) return null
  return <p role="status" style={{padding:'9px 12px',background:'var(--warning-soft)',color:'var(--text-strong)'}}>
    <strong>Check fuel history · </strong>{f.from} to {f.row.logged_at} · {f.delta.toLocaleString()} km / {f.row.volume_litres} L.
    {' '}Suspect intervals omitted from estimates only. {reference ? 'Full-tank history through '+last+' · '+reference.toFixed(2)+' L/100 km.' : 'No verified baseline.'}
  </p>
}

export function ScanReview({scans,codes}) {
  const result=compareScans(scans,codes)
  if(!result) return null
  const {latest,prior,repeated,recent,earlier}=result
  return <details className="card" style={{marginBottom:12}}>
    <summary style={{cursor:'pointer'}}>Scan comparison · {repeated.length} repeated · {recent.length} latest only · {earlier.length} earlier only</summary>
    <p>{prior.scanned_at.slice(0,10)} → {latest.scanned_at.slice(0,10)} · grouped by module and code. Coverage can differ. Absence does not confirm clearance.</p>
    {Object.entries({'Repeated':repeated,'Latest only':recent,'Earlier only':earlier}).map(([k,list])=>
      <div key={k}><strong>{k}</strong><p>{list.join(' / ')||'None'}</p></div>)}
  </details>
}

export default function Review({data,id,today,open,photoNote}) {
  const own=x=>x.vehicle_id===id
  const fuel=data.fuel.filter(own), svc=data.svc.filter(own), parts=data.parts.filter(own)
  const snags=data.snags.filter(s=>own(s)&&open.includes(s.status))
  const unassessed=snags.filter(s=>!s.safety_impact)
  const schedules=data.maint.filter(s=>own(s)&&s.is_active!==false)
  const plan=forecasts([...fuel,...svc.map(s=>({...s,logged_at:s.serviced_at}))],schedules,today)
  const links=suggestions(snags,data.codes,data.faults)
  const purchases=purchaseChecks(parts,data.jobs.filter(own),schedules)
  const missing=svc.filter(s=>missingCost(s.total_cost_kes)).length
  const zero=svc.filter(s=>!missingCost(s.total_cost_kes)&&+s.total_cost_kes===0).length
  const unpriced=data.jobs.filter(o=>own(o)&&['Open','In Progress'].includes(o.status)).flatMap(o=>o.work_order_parts||[]).filter(p=>p.status==='Planned'&&missingCost(p.unit_cost_kes)).length
  const rows=[]
  if(photoNote) rows.push(['Fuel photos',photoNote.text,'/fuel'])
  if(unassessed.length) rows.push(['Safety',unassessed.length+' open defects unassessed · '+unassessed.filter(s=>['High','Critical'].includes(s.severity)).length+' high or critical','/snags'])
  if(inspectFuel(fuel).flags.length) rows.push(['Fuel','Review incomplete intervals before using estimates','/fuel'])
  if(!schedules.length) rows.push(['Schedule','No active intervals · review available templates','/templates'])
  for(const p of plan) rows.push([p.item,[
    p.left!=null && (p.left<0 ? Math.abs(p.left).toLocaleString()+' km overdue' : p.left.toLocaleString()+' km left')+' at '+p.asOf,
    p.due && !(p.left!=null&&p.left<=0) && (p.estimated?'projected ':'calendar ')+p.due
  ].filter(Boolean).join(' · ')||'Missing baseline','/maintenance'])
  for(const l of links) rows.push(['Evidence',[l.title,l.matches.length && 'code match '+l.matches.join(', '),l.linked.length && l.linked.length+' linked fault references'].filter(Boolean).join(' · '),l.matches.length?'/dtc':'/snags'])
  for(const [name,reason,detail] of purchases) rows.push([name,reason+' · '+detail,'/parts'])
  if(unpriced) rows.push(['Purchasing',unpriced+' planned items without a unit price','/to-buy'])
  if(missing||zero||!svc.length) rows.push(['Service costs',svc.length?missing+' missing · '+zero+' recorded at zero':'No service history','/service'])
  if(data.incomplete) return <p role="alert">Some records could not load. Recommendations paused.</p>
  return <section className="spi">
    <details open><summary>Review queue · {rows.length} <small>Active vehicle</small></summary>
    <div className="spi-list">{rows.map(([key,detail,url],i)=><Link key={i} to={url}><strong>{key}</strong><span>{detail}</span><b>›</b></Link>)}</div>
    {plan[0]?.pace>0 && <small>Forecast based on {plan[0].pace.toFixed(1)} km/day over recent readings through {plan[0].asOf}. Confirm current mileage.</small>}
    </details>
    <ScanReview scans={data.scans.filter(own)} codes={data.codes.filter(own)}/>
  </section>
}
